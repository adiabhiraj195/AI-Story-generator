/**
 * Amazon Bedrock Model Registry & Diagnostic Tool
 *
 * Usage:
 *   npm run bedrock:discover
 */

import { BEDROCK_MODELS } from '../src/ai/models/bedrock-models.js';
import {
  effectiveBedrockModelId,
  effectiveBedrockRegion,
  effectiveWriterModelId,
  effectiveEvaluatorModelId,
} from '../src/config/env.js';

function main(): void {
  console.log('\n╔══════════════════════════════════════════════════════════════╗');
  console.log('║           Amazon Bedrock Models & Architecture Registry      ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');
  console.log(` Region:                ${effectiveBedrockRegion}`);
  console.log(` Active Bedrock Model:  ${effectiveBedrockModelId}`);
  console.log(` Writer Model:          ${effectiveWriterModelId}`);
  console.log(` Evaluator Model:       ${effectiveEvaluatorModelId}`);
  console.log('────────────────────────────────────────────────────────────────\n');

  console.log('Registered Bedrock Models:');
  console.log(
    'Model ID'.padEnd(46) +
      'Provider'.padEnd(12) +
      'Context'.padEnd(12) +
      'Max Out',
  );
  console.log('─'.repeat(80));

  for (const [id, meta] of Object.entries(BEDROCK_MODELS)) {
    const isDefault = id === effectiveBedrockModelId ? ' ★' : '';
    console.log(
      `${id}${isDefault}`.padEnd(46) +
        meta.provider.padEnd(12) +
        meta.contextWindow.toLocaleString().padEnd(12) +
        meta.maxOutputTokens.toLocaleString(),
    );
  }

  console.log('\n★ = Default active model');
  console.log('To change the model, update BEDROCK_MODEL_ID in your .env file.\n');
}

main();
