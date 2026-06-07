import { Router } from "express";
import { authMiddleware } from "@shared/middlewares/auth.middleware";
import { uploadSingle } from "@shared/middlewares/upload.middleware";
import { predictionController } from "../controllers/prediction.controller";
import { bffPredictionController } from "../controllers/bff_prediction.controller";
import { setMediaType } from "@shared/middlewares/setMediaType.middleware";
import * as dotenv from "dotenv";
import { logger } from "@shared/utils/logger.util";

dotenv.config();

const router = Router();

/**
 * @swagger
 * /api/predictions:
 *   post:
 *     summary: Dự đoán giống chó từ ảnh
 *     description: Upload một file ảnh để nhận diện. Yêu cầu đăng nhập.
 *     tags: [Predictions]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file:
 *                 type: string
 *                 format: binary
 *     responses:
 *       201:
 *         description: Dự đoán được tạo thành công
 */
router.post(
  "/api/predictions",
  authMiddleware,
  uploadSingle,
  setMediaType(),
  predictionController.predict
);

/**
 * @swagger
 * /api/predictions/status/{predictionId}:
 *   get:
 *     summary: Kiểm tra trạng thái dự đoán
 *     tags: [Predictions]
 *     security:
 *       - bearerAuth: []
 */
router.get(
  "/api/predictions/status/:predictionId",
  authMiddleware,
  predictionController.getPredictionStatus
);

router.get(
  "/api/bff/predict/point/:pointId",
  authMiddleware,
  bffPredictionController.getDocumentByPointId
);

export { router as predictionRoutes };