/**
 * Amazon Bedrock Converse API Connectivity & Invocation Test Script
 *
 * Usage:
 *   npm run test:bedrock                  # Run live Bedrock Converse test
 *   npm run test:bedrock -- --dry-run     # Offline verification (instantiation only)
 *   npm run test:bedrock -- --model <id>  # Test specific Bedrock model ID
 */

import { SystemMessage, HumanMessage } from '@langchain/core/messages';
import {
  createBedrockModel,
  createWriterModel,
  createEvaluatorModel,
} from '../src/ai/models/bedrock-model.factory.js';
import { extractTokenUsage } from '../src/utils/token-usage.js';
import {
  effectiveBedrockModelId,
  effectiveBedrockRegion,
  effectiveWriterModelId,
  effectiveEvaluatorModelId,
  getBedrockCredentials,
} from '../src/config/env.js';
import {
  parseBedrockError,
  formatBedrockErrorMessage,
} from '../src/utils/errors.js';
import { getModelMetadata } from '../src/ai/models/bedrock-models.js';

function getArgValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  if (index !== -1 && index + 1 < process.argv.length) {
    return process.argv[index + 1];
  }
  return undefined;
}

async function main(): Promise<void> {
  const isDryRun = process.argv.includes('--dry-run');
  const customModelId = getArgValue('--model');

  const modelId = customModelId ?? effectiveBedrockModelId;
  const creds = getBedrockCredentials();
  const metadata = getModelMetadata(modelId);

  console.log('\n╔══════════════════════════════════════════════════════════════╗');
  console.log('║               Amazon Bedrock Converse API Test               ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');
  console.log(` Target Model ID:      ${modelId}`);
  console.log(` Model Provider:       ${metadata.provider.toUpperCase()}`);
  console.log(` Region:               ${effectiveBedrockRegion}`);
  console.log(` Default Model:        ${effectiveBedrockModelId}`);
  console.log(` Writer Model:         ${effectiveWriterModelId}`);
  console.log(` Evaluator Model:      ${effectiveEvaluatorModelId}`);
  console.log(
    ` Auth Resolution:      ${
      creds ? `Explicit AWS Keys (${creds.accessKeyId.slice(0, 6)}...***)` : 'AWS Default Credential Chain'
    }`,
  );
  console.log('────────────────────────────────────────────────────────────────');

  if (isDryRun) {
    console.log('\n[DRY RUN] Offline verification requested (no external API calls)...');
    const defaultModel = createBedrockModel('default', { modelId });
    const writerModel = createWriterModel();
    const evaluatorModel = createEvaluatorModel();
    console.log(`  ✓ Default model:   ${defaultModel.modelId}`);
    console.log(`  ✓ Writer model:    ${writerModel.modelId}`);
    console.log(`  ✓ Evaluator model: ${evaluatorModel.modelId}`);
    return;
  }

  const model = createBedrockModel('default', {
    modelId,
    maxTokens: 512,
    temperature: 0.7,
  });

  console.log('\n[1/2] Invoking ConverseCommand...');
  try {
    const response = await model.invoke([
      new SystemMessage('You are a helpful AI assistant validating Amazon Bedrock connectivity. Be concise.'),
      new HumanMessage('In one sentence, what is Amazon Bedrock?'),
    ]);
    const usage = extractTokenUsage(response);
    console.log('Response:', String(response.content));
    console.log(`[${usage.inputTokens} in, ${usage.outputTokens} out]`);
  } catch (err) {
    const bedrockErr = parseBedrockError(err, { modelId, region: effectiveBedrockRegion });
    console.error('\n' + formatBedrockErrorMessage(bedrockErr) + '\n');
    process.exit(1);
  }

  console.log('\n[2/2] Invoking ConverseStreamCommand...');
  try {
    const stream = model.stream([
      new HumanMessage('Count from 1 to 5 separated by spaces.'),
    ]);
    process.stdout.write('Stream: ');
    for await (const chunk of stream) {
      if (chunk.content) {
        process.stdout.write(String(chunk.content));
      }
    }
    console.log('\n✓ All Amazon Bedrock tests completed successfully!');
  } catch (err) {
    const bedrockErr = parseBedrockError(err, { modelId, region: effectiveBedrockRegion });
    console.error('\n' + formatBedrockErrorMessage(bedrockErr) + '\n');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Unhandled error:', err);
  process.exit(1);
});
