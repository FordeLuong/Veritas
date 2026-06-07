import mongoose from "mongoose";
import { connectDB } from "./shared/config/db";
import http from 'http';
import expressWs from 'express-ws';
import app from "./app";
import { logger } from './shared/utils/logger.util';
import { startSchedulers, stopSchedulers } from "./shared/utils/scheduler.util";
import { startCleanupJob, stopCleanupJob } from "./shared/utils/cleanupafter30days.util";
import { uploadQueue } from "./shared/utils/UploadQueue.util";
import { predictionNotifier } from './shared/utils/predictionNotifier.util';

const startServer = async () => {

  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET phải được định nghĩa trong file .env");
  }

  await connectDB();

  try {
    logger.info("--> Đang xóa queue cũ...");
    await uploadQueue.drain();
    await uploadQueue.obliterate({ force: true });
    logger.info("--> Đã xóa sạch queue!");
  } catch (error) {
    logger.error("[Queue] Clean up error:", error);
  }
  const PORT = process.env.PORT || 3000;

  const server = http.createServer(app);
  const wsInstance = expressWs(app, server);
  const { app: wsApp } = wsInstance;

  // WebSocket endpoint for prediction status push notifications
  wsApp.ws('/ws/prediction-status', (ws, req) => {
    ws.on('message', (msg: string) => {
      try {
        const data = JSON.parse(msg);
        if (data.action === 'subscribe' && data.predictionId) {
          predictionNotifier.subscribe(data.predictionId, ws);
          ws.send(JSON.stringify({ event: 'subscribed', predictionId: data.predictionId }));
        } else if (data.action === 'unsubscribe' && data.predictionId) {
          predictionNotifier.unsubscribe(data.predictionId, ws);
        }
      } catch (e) {
        logger.warn('[WS] Invalid message format');
      }
    });

    ws.on('close', () => {
      predictionNotifier.removeConnection(ws);
    });
  });

  const httpServer = server.listen(PORT, () => {
    logger.info(`[Express] Connect on http://localhost:${PORT}`);
    startSchedulers();
    startCleanupJob();
  });

  const gracefulShutdown = async (signal: string) => {
    logger.info(`[Server] Received ${signal}. Starting graceful shutdown...`);

    httpServer.close(async () => {
      logger.info('[Server] HTTP server closed.');

      stopSchedulers();
      stopCleanupJob();

      try {
        await mongoose.connection.close();
        logger.info('[MongoDB] Connection closed.');
      } catch (err) {
        logger.error('[MongoDB] Error closing connection:', err);
      }

      logger.info('[Server] Graceful shutdown complete.');
      process.exit(0);
    });

    setTimeout(() => {
      logger.error('[Server] Could not close connections in time, forcefully shutting down');
      process.exit(1);
    }, 10000);
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
};

startServer();