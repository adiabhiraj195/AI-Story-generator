import {
  BedrockRuntimeClient,
  ConverseCommand,
  ConverseStreamCommand,
  type ContentBlock,
  type Message,
  type SystemContentBlock,
} from '@aws-sdk/client-bedrock-runtime';
import { AIMessage, AIMessageChunk, BaseMessage } from '@langchain/core/messages';
import type { BaseLanguageModelInput } from '@langchain/core/language_models/base';
import {
  env,
  effectiveBedrockModelId,
  effectiveBedrockRegion,
  effectiveWriterModelId,
  effectiveEvaluatorModelId,
  getBedrockCredentials,
  type AwsCredentials,
} from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { parseBedrockError } from '../../utils/errors.js';
import { getModelMetadata } from './bedrock-models.js';

// ---------------------------------------------------------------------------
// Model configuration
// ---------------------------------------------------------------------------

export interface ModelConfig {
  modelId: string;
  region?: string | undefined;
  credentials?: AwsCredentials | undefined;
  temperature: number;
  maxTokens: number;
  maxRetries?: number | undefined;
  streaming?: boolean | undefined;
}

export type ModelRole =
  | 'default'
  | 'writer'
  | 'evaluator'
  | 'concept'
  | 'hooks'
  | 'outline'
  | 'revision';

const ROLE_CONFIGS: Record<ModelRole, Partial<ModelConfig>> = {
  default: {
    temperature: 0.7,
    maxTokens: 2048,
  },
  concept: {
    temperature: 0.7,
    maxTokens: 2048,
  },
  hooks: {
    temperature: 0.7,
    maxTokens: 2048,
  },
  outline: {
    temperature: 0.7,
    maxTokens: 4096,
  },
  writer: {
    temperature: 0.85,
    maxTokens: env.BEDROCK_WRITER_MAX_TOKENS ?? 4096,
  },
  evaluator: {
    temperature: 0.1,
    maxTokens: env.BEDROCK_EVALUATOR_MAX_TOKENS ?? 2048,
  },
  revision: {
    temperature: 0.75,
    maxTokens: env.BEDROCK_WRITER_MAX_TOKENS ?? 4096,
  },
};

function getModelIdForRole(role: ModelRole): string {
  if (role === 'evaluator') return effectiveEvaluatorModelId;
  if (role === 'writer' || role === 'revision') return effectiveWriterModelId;
  if (role === 'concept' || role === 'hooks' || role === 'outline') return effectiveWriterModelId;
  return effectiveBedrockModelId;
}

// ---------------------------------------------------------------------------
// Message conversion helpers
// ---------------------------------------------------------------------------

function extractMessageText(content: unknown): string {
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((item) => {
        if (typeof item === 'string') return item;
        if (item && typeof item === 'object' && 'text' in item) {
          return String((item as { text: unknown }).text ?? '');
        }
        return '';
      })
      .join('');
  }
  if (content && typeof content === 'object' && 'text' in content) {
    return String((content as { text: unknown }).text ?? '');
  }
  return String(content ?? '');
}

function toBedrockMessages(input: BaseLanguageModelInput): {
  system: SystemContentBlock[];
  messages: Message[];
} {
  const system: SystemContentBlock[] = [];
  const messages: Message[] = [];

  let rawMessages: BaseMessage[] = [];
  if (typeof input === 'string') {
    messages.push({ role: 'user', content: [{ text: input }] });
    return { system, messages };
  }
  if (Array.isArray(input)) {
    rawMessages = input as BaseMessage[];
  } else if (input && typeof input === 'object' && 'toChatMessages' in input) {
    rawMessages = (input as { toChatMessages: () => BaseMessage[] }).toChatMessages();
  }

  for (const msg of rawMessages) {
    const type = typeof msg._getType === 'function' ? msg._getType() : 'human';
    const text = extractMessageText(msg.content).trim();
    if (!text) continue;

    if (type === 'system') {
      system.push({ text });
    } else if (type === 'ai') {
      const last = messages[messages.length - 1];
      if (last && last.role === 'assistant') {
        last.content = [...(last.content ?? []), { text }];
      } else {
        messages.push({ role: 'assistant', content: [{ text }] });
      }
    } else {
      const last = messages[messages.length - 1];
      if (last && last.role === 'user') {
        last.content = [...(last.content ?? []), { text }];
      } else {
        messages.push({ role: 'user', content: [{ text }] });
      }
    }
  }

  return { system, messages };
}

function extractConverseText(contentBlocks: ContentBlock[] | undefined): string {
  if (!contentBlocks || contentBlocks.length === 0) return '';
  return contentBlocks
    .filter((block): block is ContentBlock & { text: string } => typeof block.text === 'string')
    .map((block) => block.text)
    .join('');
}

// ---------------------------------------------------------------------------
// Bedrock Converse Chat Model
// ---------------------------------------------------------------------------

export interface StructuredOutputOptions {
  method?: string;
  includeRaw?: boolean;
  name?: string;
}

interface ZodLikeSchema<T = unknown> {
  safeParse?: (data: unknown) => { success: true; data: T } | { success: false; error: unknown };
}

export class BedrockConverseChatModel {
  public readonly modelId: string;
  public readonly region: string;
  public readonly temperature: number;
  public readonly maxTokens: number;
  public readonly client: BedrockRuntimeClient;

  constructor(config: {
    modelId: string;
    region: string;
    temperature: number;
    maxTokens: number;
    credentials?: AwsCredentials | undefined;
    maxRetries?: number | undefined;
  }) {
    this.modelId = config.modelId;
    this.region = config.region;
    this.temperature = config.temperature;
    this.maxTokens = config.maxTokens;
    this.client = new BedrockRuntimeClient({
      region: config.region,
      maxAttempts: config.maxRetries ?? 5,
      retryMode: 'adaptive',
      ...(config.credentials ? { credentials: config.credentials } : {}),
    });
  }

  /** Backward-compatible property matching ChatGroq.model */
  get model(): string {
    return this.modelId;
  }

  async invoke(input: BaseLanguageModelInput): Promise<AIMessage> {
    const { system, messages } = toBedrockMessages(input);

    const command = new ConverseCommand({
      modelId: this.modelId,
      ...(system.length > 0 ? { system } : {}),
      messages,
      inferenceConfig: {
        maxTokens: this.maxTokens,
        temperature: this.temperature,
      },
    });

    const response = await this.client.send(command);
    const text = extractConverseText(response.output?.message?.content);
    const inputTokens = response.usage?.inputTokens ?? 0;
    const outputTokens = response.usage?.outputTokens ?? 0;

    return new AIMessage({
      content: text,
      usage_metadata: {
        input_tokens: inputTokens,
        output_tokens: outputTokens,
        total_tokens: inputTokens + outputTokens,
      },
      response_metadata: {
        modelId: this.modelId,
        stopReason: response.stopReason,
        usage: {
          input_tokens: inputTokens,
          output_tokens: outputTokens,
        },
      },
    });
  }

  async *stream(input: BaseLanguageModelInput): AsyncGenerator<AIMessageChunk> {
    const { system, messages } = toBedrockMessages(input);

    const command = new ConverseStreamCommand({
      modelId: this.modelId,
      ...(system.length > 0 ? { system } : {}),
      messages,
      inferenceConfig: {
        maxTokens: this.maxTokens,
        temperature: this.temperature,
      },
    });

    const response = await this.client.send(command);
    if (!response.stream) return;

    for await (const event of response.stream) {
      const deltaText = event.contentBlockDelta?.delta?.text;
      if (deltaText) {
        yield new AIMessageChunk({ content: deltaText });
      }
      if (event.metadata?.usage) {
        const inputTokens = event.metadata.usage.inputTokens ?? 0;
        const outputTokens = event.metadata.usage.outputTokens ?? 0;
        yield new AIMessageChunk({
          content: '',
          usage_metadata: {
            input_tokens: inputTokens,
            output_tokens: outputTokens,
            total_tokens: inputTokens + outputTokens,
          },
        });
      }
    }
  }

  bind(_kwargs: Record<string, unknown>): this {
    return this;
  }

  withStructuredOutput<T = unknown>(
    schema: ZodLikeSchema<T> | Record<string, unknown>,
    config?: StructuredOutputOptions,
  ) {
    return {
      invoke: async (input: BaseLanguageModelInput) => {
        const raw = await this.invoke(input);
        let parsed: unknown = undefined;

        if (typeof raw.content === 'string' && raw.content.trim().length > 0) {
          const json = extractJsonFromText(raw.content);
          const zodSchema = schema as ZodLikeSchema<T>;
          if (typeof zodSchema?.safeParse === 'function') {
            const validated = zodSchema.safeParse(json);
            parsed = validated.success ? validated.data : json;
          } else {
            parsed = json;
          }
        }

        if (config?.includeRaw) {
          return { raw, parsed };
        }
        return parsed;
      },
    };
  }
}

// ---------------------------------------------------------------------------
// Factory functions
// ---------------------------------------------------------------------------

/**
 * Create a BedrockConverseChatModel instance for a given role.
 */
export function createBedrockModel(
  role: ModelRole = 'default',
  overrides?: Partial<ModelConfig>,
): BedrockConverseChatModel {
  const roleDefaults = ROLE_CONFIGS[role] ?? ROLE_CONFIGS.default;
  const modelId = overrides?.modelId ?? getModelIdForRole(role);
  const region = overrides?.region ?? effectiveBedrockRegion ?? 'us-east-1';
  const credentials = overrides?.credentials ?? getBedrockCredentials();
  const temperature = overrides?.temperature ?? roleDefaults.temperature ?? 0.7;
  const maxTokens = overrides?.maxTokens ?? roleDefaults.maxTokens ?? 2048;
  const maxRetries = overrides?.maxRetries ?? 5;
  const metadata = getModelMetadata(modelId);

  logger.debug(
    {
      role,
      modelId,
      region,
      temperature,
      maxTokens,
      hasExplicitCredentials: Boolean(credentials),
      provider: metadata.provider,
    },
    '[bedrock] Creating model instance',
  );

  return new BedrockConverseChatModel({
    modelId,
    region,
    temperature,
    maxTokens,
    credentials,
    maxRetries,
  });
}

/**
 * Create a writer model instance.
 */
export function createWriterModel(overrides?: Partial<ModelConfig>): BedrockConverseChatModel {
  return createBedrockModel('writer', overrides);
}

/**
 * Create an evaluator model instance.
 */
export function createEvaluatorModel(overrides?: Partial<ModelConfig>): BedrockConverseChatModel {
  return createBedrockModel('evaluator', overrides);
}

/**
 * Safely invoke a Bedrock model with robust, informative error handling.
 */
export async function invokeBedrockSafely(
  model: BedrockConverseChatModel,
  input: BaseLanguageModelInput,
) {
  try {
    return await model.invoke(input);
  } catch (err) {
    const bedrockErr = parseBedrockError(err, {
      modelId: model.modelId,
      region: model.region,
    });
    logger.error(
      {
        modelId: model.modelId,
        region: model.region,
        errorCode: bedrockErr.awsErrorCode,
        isRetryable: bedrockErr.isRetryable,
        err: bedrockErr.message,
      },
      '[bedrock] Model invocation failed',
    );
    throw bedrockErr;
  }
}

// ---------------------------------------------------------------------------
// JSON parsing & repair utilities
// ---------------------------------------------------------------------------

function autoCloseJson(str: string): string {
  let inString = false;
  let escape = false;
  const stack: string[] = [];

  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (char === '\\') {
      escape = true;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (char === '{' || char === '[') {
        stack.push(char);
      } else if (char === '}') {
        if (stack[stack.length - 1] === '{') stack.pop();
      } else if (char === ']') {
        if (stack[stack.length - 1] === '[') stack.pop();
      }
    }
  }

  let closed = str;
  if (inString) {
    closed += '"';
  }
  while (stack.length > 0) {
    const last = stack.pop();
    if (last === '{') closed += '}';
    else if (last === '[') closed += ']';
  }

  return closed.replace(/,(\s*[}\]])/g, '$1');
}

function escapeControlCharsInJsonStrings(str: string): string {
  let inString = false;
  let escape = false;
  let result = '';

  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    if (escape) {
      result += char;
      escape = false;
      continue;
    }
    if (char === '\\') {
      escape = true;
      result += char;
      continue;
    }
    if (char === '"') {
      inString = !inString;
      result += char;
      continue;
    }
    if (inString) {
      if (char === '\n') {
        result += '\\n';
      } else if (char === '\r') {
        result += '\\r';
      } else if (char === '\t') {
        result += '\\t';
      } else {
        result += char;
      }
    } else {
      result += char;
    }
  }

  return result;
}

/**
 * Attempts to parse JSON string, applying repairs for common LLM syntax issues:
 * unescaped string newlines, comments, trailing commas, single-quotes, and unclosed brackets.
 */
export function parseJsonWithRepairs(str: string): unknown {
  try {
    return JSON.parse(str);
  } catch {
    const escaped = escapeControlCharsInJsonStrings(str);
    try {
      return JSON.parse(escaped);
    } catch {
      const repaired = escaped
        .replace(/(^|[^\\])\/\/.*$/gm, '$1')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/,(\s*[}\]])/g, '$1')
        .trim();

      try {
        return JSON.parse(repaired);
      } catch {
        try {
          const autoClosed = autoCloseJson(repaired);
          return JSON.parse(autoClosed);
        } catch {
          try {
            const doubleQuoted = repaired
              .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, '"$1"')
              .replace(/,(\s*[}\]])/g, '$1');
            return JSON.parse(doubleQuoted);
          } catch {
            return JSON.parse(repaired);
          }
        }
      }
    }
  }
}

/**
 * Parse JSON from an LLM text or message response with robust error recovery.
 */
export function extractJsonFromText(raw: unknown): unknown {
  if (raw === null || raw === undefined) {
    throw new Error('extractJsonFromText received null or undefined input');
  }

  let text: string;
  if (typeof raw === 'string') {
    text = raw;
  } else if (Array.isArray(raw)) {
    text = raw
      .map((item) => (typeof item === 'string' ? item : (item as { text?: string })?.text ?? ''))
      .join('');
  } else if (typeof raw === 'object' && 'text' in (raw as Record<string, unknown>)) {
    text = String((raw as { text: unknown }).text);
  } else {
    text = String(raw);
  }

  let cleaned = text.trim();

  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  cleaned = cleaned.replace(/<thought>[\s\S]*?<\/thought>/gi, '').trim();

  const fenceMatches = [...cleaned.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)];
  if (fenceMatches.length > 0) {
    for (const match of fenceMatches) {
      const block = match[1]?.trim();
      if (block && (block.startsWith('{') || block.startsWith('['))) {
        try {
          return parseJsonWithRepairs(block);
        } catch {
          // Try next fence block or fall through
        }
      }
    }
  }

  const firstBrace = cleaned.indexOf('{');
  const firstBracket = cleaned.indexOf('[');

  let startIdx = -1;
  let isObject = false;

  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
    startIdx = firstBrace;
    isObject = true;
  } else if (firstBracket !== -1) {
    startIdx = firstBracket;
    isObject = false;
  }

  if (startIdx !== -1) {
    const endChar = isObject ? '}' : ']';
    const lastIdx = cleaned.lastIndexOf(endChar);
    if (lastIdx > startIdx) {
      const candidate = cleaned.substring(startIdx, lastIdx + 1);
      try {
        return parseJsonWithRepairs(candidate);
      } catch {
        // Fall back to general parse
      }
    }
  }

  return parseJsonWithRepairs(cleaned);
}

// ---------------------------------------------------------------------------
// Backward-compatibility aliases
// ---------------------------------------------------------------------------
export const createGroqModel = createBedrockModel;
export const createModel = createBedrockModel;
export const invokeGroqSafely = invokeBedrockSafely;
