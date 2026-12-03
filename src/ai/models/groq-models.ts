/**
 * Backward compatibility re-export.
 * LLM provider has been transitioned from Groq to AWS Bedrock.
 */
export * from './bedrock-models.js';
export { BEDROCK_MODELS as GROQ_MODELS } from './bedrock-models.js';
