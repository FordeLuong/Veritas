import { createClient } from 'redis';
import { logger } from './logger.util';

const redisUrl = process.env.REDIS_URL as string;

let client: ReturnType<typeof createClient> | null = null;

if (!redisUrl) {
  logger.warn('REDIS_URL is not defined. Guest token limiter will not work.');
} else {
  client = createClient({
    url: redisUrl,
    socket: {
      reconnectStrategy: (retries) => {
        if (retries > 5) {
          logger.error('[Redis] Max reconnection retries reached. Stopping retries.');
          return false;
        }
        return Math.min(retries * 500, 5000);
      },
      connectTimeout: 5000,
    }
  });

  client.on('connect', () => {
    logger.info('[Redis] Connecting...');
  });

  client.on('ready', () => {
    logger.info('[Redis] Connected and ready on ' + redisUrl.split('@').pop()); // Hide credentials in log
  });

  client.on('error', (err) => {
    logger.error('[Redis] Redis Client Error:', err.message);
  });

  // Attempt to connect but don't let it crash the process
  client.connect().catch(err => {
    logger.error('[Redis] Initial connection failed:', err.message);
  });
}

export const redisClient = client;