import { Queue, Worker, Job } from 'bullmq';
import { logger } from "./logger.util";
import IORedis from 'ioredis';
import { connection } from 'mongoose';

const getRedisConfig = () => {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    const isTls = redisUrl.startsWith('rediss://');
    return {
        maxRetriesPerRequest: null,
        enableReadyCheck: false, // Don't block if not ready
        family: 4, // Force IPv4
        connectTimeout: 10000, 
        keepAlive: 10000,
        retryStrategy: (times: number) => {
            if (times > 3) {
                logger.error(`[Redis-Queue] Redis connection failed after ${times} attempts. Check REDIS_URL.`);
                return null; // Stop retrying
            }
            return Math.min(times * 1000, 5000);
        },
        ...(isTls && {
            tls: {
                rejectUnauthorized: false
            }
        })
    };
};

const redisConfig = getRedisConfig();

export interface UploadJobData {
    predictionId: string;
    mediaId: string;
    predictionHistoryId: string;
    userId: string | undefined;
    directoryId: string | undefined;
    filePath: string;
    fileOriginalName: string;
    fileType: "image";
    predictionResult: {
        predictions: any[];
        vector_point_ids?: string[];
        // processed_media_base64: string; // REMOVED: Too large for Redis
    };
    processedMediaPathTemp?: string; // ADDED: Path to temp file containing Base64
    modelName: string;
    startTime: number;
    analyticsData: any;
}

// 1. Tạo Queue để Producer (PredictionService) đẩy job vào
export const uploadQueue = new Queue<UploadJobData>('upload-queue', {
    connection: new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', redisConfig)
});
// 2. Tạo Worker để xử lý job (Consumer)
const worker = new Worker<UploadJobData>('upload-queue', async (job: Job<UploadJobData>) => {
    logger.info(`[UploadWorker] Processing job ${job.id} for prediction ${job.data.predictionId}`);
    try {
        const { predictionService } = await import("@modules/prediction/services/prediction.service");
        await predictionService.processBackgroundUpload(job.data);
        logger.info(`[UploadWorker] Job ${job.id} completed`);
    } catch (error) {
        logger.error(`[UploadWorker] Job ${job.id} failed`, error);
        throw error;
    }
}, {
    connection: new IORedis(process.env.REDIS_URL || 'redis://localhost:6379', redisConfig), // <--- Connection riêng
    concurrency: 2
});
worker.on('error', err => {
    logger.error(`[UploadWorker] Worker error: ${err.message}`);
});

worker.on('ready', () => {
    logger.info(`[UploadWorker] Worker is ready and listening on queue 'upload-queue'`);
});
worker.on('completed', job => {
    logger.info(`[UploadWorker] Job ${job.id} has completed!`);
});

worker.on('failed', (job, err) => {
    logger.error(`[UploadWorker] Job ${job?.id} has failed with ${err.message}`);
});