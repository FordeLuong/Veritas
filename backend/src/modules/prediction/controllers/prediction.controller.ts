import { Request, Response } from "express";
import { predictionService } from "@modules/prediction/services/prediction.service";
import { BadRequestError } from "@shared/errors";
import { transformMediaURLs } from "@shared/utils/media.util";
import { logger } from "@shared/utils/logger.util";
import { redisClient } from "@shared/utils/redis.util";
import { UserDoc } from "@modules/user/models/user.model";

export const predictionController = {
  getPredictionStatus: async (req: Request, res: Response) => {
    const { predictionId } = req.params;
    const status = await predictionService.getPredictionStatus(predictionId);
    res.json(status);
  },
  predict: async (req: Request, res: Response) => {
    const startTime = Date.now();
    const user = (req as any).user as UserDoc | undefined;
    const userId = user?._id;
    const file = req.file;

    // 0. LOCKING KEY (Rate Limit per User)
    let lockKey = '';
    if (userId) {
      lockKey = `predict:lock:user:${userId}`;
    } else {
      const ip = req.ip || req.socket.remoteAddress;
      lockKey = `predict:lock:ip:${ip}`;
    }

    if (redisClient) {
      const acquired = await redisClient.set(lockKey, 'processing', { NX: true, EX: 10 });
      if (!acquired) {
        throw new BadRequestError("Hệ thống đang xử lý yêu cầu trước đó của bạn. Vui lòng đợi.");
      }
    }

    try {
      if (!file) {
        throw new BadRequestError("Không có file nào được cung cấp.");
      }

      // Chỉ hỗ trợ image cho OCR
      const result = await predictionService.makePrediction(userId, file, "image", req);

      const responseData = transformMediaURLs(req, result);

      const duration = Date.now() - startTime;
      logger.info(`[PERF] CONTROLLER | Total: ${duration}ms`);

      res.status(200).json({
        message: `Dự đoán tài liệu thành công.`,
        data: responseData,
      });
    } finally {
      if (redisClient) {
        await redisClient.del(lockKey);
      }
    }
  },
};
