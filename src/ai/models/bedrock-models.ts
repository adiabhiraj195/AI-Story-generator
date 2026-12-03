/**
 * Amazon Bedrock Model Registry & Metadata
 *
 * Defines model IDs, capabilities, context windows, and token limits
 * for foundation models served via Amazon Bedrock Converse API.
 */

export type ModelProvider = 'openai' | 'anthropic' | 'amazon' | 'meta' | 'mistral' | 'other';

export interface ModelMetadata {
  id: string;
  name: string;
  provider: ModelProvider;
  contextWindow: number;
  maxOutputTokens: number;
  defaultTemperature: number;
  supportsStreaming: boolean;
  supportsToolCalling: boolean;
  supportsStructuredOutput: boolean;
  pricingUsdPer1k?: {
    input: number;
    output: number;
  };
}

export const BEDROCK_MODELS: Record<string, ModelMetadata> = {
  // ─── OpenAI OSS Models on Bedrock ────────────────────────────────────────
  'openai.gpt-oss-120b-1:0': {
    id: 'openai.gpt-oss-120b-1:0',
    name: 'OpenAI GPT-OSS 120B',
    provider: 'openai',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    defaultTemperature: 0.7,
    supportsStreaming: true,
    supportsToolCalling: true,
    supportsStructuredOutput: true,
  },
  'openai.gpt-oss-20b-1:0': {
    id: 'openai.gpt-oss-20b-1:0',
    name: 'OpenAI GPT-OSS 20B',
    provider: 'openai',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    defaultTemperature: 0.7,
    supportsStreaming: true,
    supportsToolCalling: true,
    supportsStructuredOutput: true,
  },

  // ─── Anthropic Claude Models on Bedrock ──────────────────────────────────
  'us.anthropic.claude-3-5-sonnet-20241022-v2:0': {
    id: 'us.anthropic.claude-3-5-sonnet-20241022-v2:0',
    name: 'Claude 3.5 Sonnet v2 (US)',
    provider: 'anthropic',
    contextWindow: 200_000,
    maxOutputTokens: 8192,
    defaultTemperature: 0.7,
    supportsStreaming: true,
    supportsToolCalling: true,
    supportsStructuredOutput: true,
    pricingUsdPer1k: { input: 0.003, output: 0.015 },
  },
  'us.anthropic.claude-3-5-haiku-20241022-v1:0': {
    id: 'us.anthropic.claude-3-5-haiku-20241022-v1:0',
    name: 'Claude 3.5 Haiku (US)',
    provider: 'anthropic',
    contextWindow: 200_000,
    maxOutputTokens: 8192,
    defaultTemperature: 0.7,
    supportsStreaming: true,
    supportsToolCalling: true,
    supportsStructuredOutput: true,
    pricingUsdPer1k: { input: 0.001, output: 0.005 },
  },

  // ─── Amazon Nova Models on Bedrock ───────────────────────────────────────
  'us.amazon.nova-pro-v1:0': {
    id: 'us.amazon.nova-pro-v1:0',
    name: 'Amazon Nova Pro (US)',
    provider: 'amazon',
    contextWindow: 300_000,
    maxOutputTokens: 5120,
    defaultTemperature: 0.7,
    supportsStreaming: true,
    supportsToolCalling: true,
    supportsStructuredOutput: true,
    pricingUsdPer1k: { input: 0.0008, output: 0.0032 },
  },
  'us.amazon.nova-lite-v1:0': {
    id: 'us.amazon.nova-lite-v1:0',
    name: 'Amazon Nova Lite (US)',
    provider: 'amazon',
    contextWindow: 300_000,
    maxOutputTokens: 5120,
    defaultTemperature: 0.7,
    supportsStreaming: true,
    supportsToolCalling: true,
    supportsStructuredOutput: true,
    pricingUsdPer1k: { input: 0.00006, output: 0.00024 },
  },

  // ─── Meta Llama Models on Bedrock ────────────────────────────────────────
  'us.meta.llama3-3-70b-instruct-v1:0': {
    id: 'us.meta.llama3-3-70b-instruct-v1:0',
    name: 'Llama 3.3 70B Instruct (US)',
    provider: 'meta',
    contextWindow: 128_000,
    maxOutputTokens: 8192,
    defaultTemperature: 0.7,
    supportsStreaming: true,
    supportsToolCalling: true,
    supportsStructuredOutput: true,
    pricingUsdPer1k: { input: 0.00072, output: 0.00072 },
  },
};

/**
 * Returns model metadata if registered, or a fallback metadata object for custom IDs.
 */
export function getModelMetadata(modelId: string): ModelMetadata {
  const existing = BEDROCK_MODELS[modelId];
  if (existing) return existing;

  let provider: ModelProvider = 'other';
  if (modelId.includes('openai')) provider = 'openai';
  else if (modelId.includes('anthropic') || modelId.includes('claude')) provider = 'anthropic';
  else if (modelId.includes('amazon') || modelId.includes('nova')) provider = 'amazon';
  else if (modelId.includes('llama') || modelId.includes('meta')) provider = 'meta';
  else if (modelId.includes('mistral')) provider = 'mistral';

  return {
    id: modelId,
    name: modelId,
    provider,
    contextWindow: 128_000,
    maxOutputTokens: 4096,
    defaultTemperature: 0.7,
    supportsStreaming: true,
    supportsToolCalling: true,
    supportsStructuredOutput: true,
  };
}
