import cors from 'cors';
import dotenv from 'dotenv';
import { logger } from "@shared/utils/logger.util";

dotenv.config();

const allowedOrigins: string[] = [
  'http://localhost:5000',
  'http://localhost:3001',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:3001',
  'http://127.0.0.1:5000',
  'http://localhost',
  'http://127.0.0.1',
  "https://dogdexai.vercel.app",
  "https://dogdexx.vercel.app",
];

if (process.env.FRONTEND_URL) {
  allowedOrigins.push(
    ...process.env.FRONTEND_URL.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  );
}
if (process.env.BACKEND_URL) allowedOrigins.push(process.env.BACKEND_URL);
if (process.env.RENDER_EXTERNAL_URL) allowedOrigins.push(process.env.RENDER_EXTERNAL_URL);

const allowedOriginPatterns = [
  /^https:\/\/veritas(-[a-z0-9-]+)?\.vercel\.app$/,
];

const exposedHeaders = [
  'X-User-Tokens-Limit',
  'X-User-Tokens-Remaining',
  'X-Trial-Tokens-Limit',
  'X-Trial-Tokens-Remaining',
];

export const corsMiddleware = cors({
  origin: (origin, callback) => {
    if (!origin) {
      callback(null, true);
      return;
    }
    if (allowedOrigins.includes(origin) || allowedOriginPatterns.some((pattern) => pattern.test(origin))) {
      callback(null, true);
    } else {
      logger.error(`[CORS] Rejected origin: ${origin}`);
      callback(new Error('Not allowed by CORS'));
    }
  },
  credentials: true,
  exposedHeaders: exposedHeaders,
});
