import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BedrockRuntimeClient, ConverseCommand, ConverseStreamCommand } from '@aws-sdk/client-bedrock-runtime';
import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import { z } from 'zod';
import { createBedrockModel } from '../../src/ai/models/bedrock-model.factory.js';

describe('BedrockConverseChatModel', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('sends ConverseCommand with modelId, system, messages, and inferenceConfig.maxTokens', async () => {
    const sendSpy = vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockResolvedValueOnce({
      output: {
        message: {
          role: 'assistant',
          content: [{ text: 'Amazon Bedrock is a managed generative AI service.' }],
        },
      },
      usage: {
        inputTokens: 15,
        outputTokens: 10,
        totalTokens: 25,
      },
      stopReason: 'end_turn',
    } as never);

    const model = createBedrockModel('default', {
      modelId: 'openai.gpt-oss-120b-1:0',
      maxTokens: 512,
      temperature: 0.7,
    });

    const response = await model.invoke([
      new SystemMessage('Be concise.'),
      new HumanMessage('In one sentence, what is Amazon Bedrock?'),
    ]);

    expect(sendSpy).toHaveBeenCalledTimes(1);
    const cmd = sendSpy.mock.calls[0]?.[0];
    expect(cmd).toBeInstanceOf(ConverseCommand);
    expect((cmd as ConverseCommand).input).toMatchObject({
      modelId: 'openai.gpt-oss-120b-1:0',
      system: [{ text: 'Be concise.' }],
      messages: [{ role: 'user', content: [{ text: 'In one sentence, what is Amazon Bedrock?' }] }],
      inferenceConfig: { maxTokens: 512, temperature: 0.7 },
    });

    expect(response.content).toBe('Amazon Bedrock is a managed generative AI service.');
    expect(response.usage_metadata).toEqual({
      input_tokens: 15,
      output_tokens: 10,
      total_tokens: 25,
    });
  });

  it('supports withStructuredOutput with includeRaw and Zod validation', async () => {
    vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockResolvedValueOnce({
      output: {
        message: {
          role: 'assistant',
          content: [{ text: '```json\n{"title":"Test Story","score":9}\n```' }],
        },
      },
      usage: { inputTokens: 20, outputTokens: 12, totalTokens: 32 },
      stopReason: 'end_turn',
    } as never);

    const schema = z.object({ title: z.string(), score: z.number() });
    const model = createBedrockModel('evaluator');
    const structured = model.withStructuredOutput(schema, { method: 'jsonMode', includeRaw: true });

    const result = (await structured.invoke([new HumanMessage('Evaluate')])) as {
      raw: { usage_metadata?: { input_tokens: number; output_tokens: number } };
      parsed: { title: string; score: number };
    };

    expect(result.parsed).toEqual({ title: 'Test Story', score: 9 });
    expect(result.raw.usage_metadata).toEqual({
      input_tokens: 20,
      output_tokens: 12,
      total_tokens: 32,
    });
  });

  it('supports bind() and stream() via ConverseStreamCommand', async () => {
    async function* mockStream() {
      yield { contentBlockDelta: { delta: { text: 'Hello ' } } };
      yield { contentBlockDelta: { delta: { text: 'Bedrock' } } };
      yield { metadata: { usage: { inputTokens: 5, outputTokens: 2 } } };
    }

    const sendSpy = vi.spyOn(BedrockRuntimeClient.prototype, 'send').mockResolvedValueOnce({
      stream: mockStream(),
    } as never);

    const model = createBedrockModel('writer').bind({ response_format: { type: 'json_object' } });
    const chunks: string[] = [];
    for await (const chunk of model.stream([new HumanMessage('Hi')])) {
      if (chunk.content) chunks.push(String(chunk.content));
    }

    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(sendSpy.mock.calls[0]?.[0]).toBeInstanceOf(ConverseStreamCommand);
    expect(chunks.join('')).toBe('Hello Bedrock');
  });
});
