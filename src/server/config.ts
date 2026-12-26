import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

const rawGeminiKey = (process.env.GEMINI_API_KEY || '').trim();
const isPlaceholderKey =
  !rawGeminiKey ||
  rawGeminiKey === 'your-gemini-api-key-here' ||
  rawGeminiKey.toLowerCase().includes('placeholder');

export const config = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || 'development',
  databasePath: path.resolve(process.cwd(), process.env.DATABASE_PATH || './data/twiggy.db'),
  tokenSecret: process.env.TOKEN_SECRET || 'twiggy-genie-dev-secret-change-in-production-2026',
  geminiApiKey: isPlaceholderKey ? '' : rawGeminiKey,
  geminiModel: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
  orderTickMs: Number(process.env.ORDER_TICK_MS || 12000),
  confirmationTtlMs: Number(process.env.CONFIRMATION_TTL_MS || 300000),
  publicBaseUrl: process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`,
  datasetDir: path.resolve(process.cwd(), './data/twiggy_genie_v1'),
};
