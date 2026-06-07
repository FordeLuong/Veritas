import { Router } from "express";
import { bffPredictionController } from "../controllers/bff_prediction.controller";
import { uploadSingle, uploadMultiple, uploadCompare } from "@shared/middlewares/upload.middleware";
import { authMiddleware } from "@shared/middlewares/auth.middleware";
import { tokenConfig } from "@shared/config/token.config";
import { validate } from "@shared/middlewares/validation.middleware";
import {
    PredictUrlSchema,
    FeedbackSchema,
    ChatSchema,
} from "@shared/types/zod/prediction.zod";
const router = Router();

/**
 * @swagger
 * /bff/predict/image:
 *   post:
 *     summary: "(BFF) Dự đoán từ một ảnh"
 *     tags: [BFF-Prediction]
 *     description: |
 *       Tải lên một file ảnh để trích xuất dữ liệu tài liệu. 
 *       Endpoint này yêu cầu đăng nhập.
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
 *                 description: File ảnh/tài liệu cần xử lý.
 *     responses:
 *       200:
 *         description: Dự đoán thành công.
 *       401:
 *         description: Unauthorized - Yêu cầu đăng nhập.
 *       500:
 *         description: Lỗi máy chủ nội bộ.
 */
router.post(
    "/image",
    authMiddleware,
    uploadSingle,
    bffPredictionController.predictImage
);

/**
 * @swagger
 * /bff/predict/batch:
 *   post:
 *     summary: "(BFF) Dự đoán từ nhiều ảnh"
 *     tags: [BFF-Prediction]
 *     description: |
 *       Tải lên nhiều file ảnh để nhận diện hàng loạt. 
 *       Endpoint này yêu cầu đăng nhập.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               files:
 *                 type: array
 *                 items:
 *                   type: string
 *                   format: binary
 *                 description: Mảng các file ảnh cần dự đoán.
 *     responses:
 *       200:
 *         description: Dự đoán thành công.
 *       401:
 *         description: Unauthorized.
 *       500:
 *         description: Lỗi máy chủ nội bộ.
 */
router.post(
    "/batch",
    authMiddleware,
    uploadMultiple,
    bffPredictionController.predictBatch
);

/**
 * @swagger
 * /bff/predict/validate:
 *   post:
 *     summary: "(BFF) Xác thực độ tin cậy biểu mẫu JSON"
 *     tags: [BFF-Prediction]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200: { description: "Validation Success." }
 */
router.post(
    "/validate",
    authMiddleware,
    bffPredictionController.validateDocument
);

/**
 * @swagger
 * /bff/predict/preprocess-image:
 *   post:
 *     summary: "(BFF) Tiền xử lý ảnh (Denoise, Clahe, Binarize...)"
 *     tags: [BFF-Prediction]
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
 *       200: { description: "Preprocess Success." }
 */
router.post(
    "/preprocess-image",
    authMiddleware,
    uploadSingle,
    bffPredictionController.preprocessImage
);

/**
 * @swagger
 * /bff/predict/convert-address:
 *   post:
 *     summary: "(BFF) Chuẩn hóa địa chỉ (Cũ sang Mới)"
 *     tags: [BFF-Prediction]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *     responses:
 *       200: { description: "Convert Success." }
 */
router.post(
    "/convert-address",
    authMiddleware,
    bffPredictionController.convertAddress
);

/**
 * @swagger
 * /bff/predict/compare:
 *   post:
 *     summary: "(BFF) So sánh hai tài liệu (OCR vs DOCX)"
 *     tags: [BFF-Prediction]
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               file_a: { type: string, format: binary }
 *               file_b: { type: string, format: binary }
 *     responses:
 *       200: { description: "Compare Success." }
 */
router.post(
    "/compare",
    authMiddleware,
    uploadCompare,
    bffPredictionController.compareDocuments
);

/**
 * @swagger
 * /bff/predict/vlm/extract-json:
 *   post:
 *     summary: "(BFF) Tuỳ chỉnh Custom VLM Extract"
 *     tags: [BFF-Prediction]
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
 *               prompt:
 *                 type: string
 *     responses:
 *       200: { description: "Extract Success." }
 */
router.post(
    "/vlm/extract-json",
    authMiddleware,
    uploadSingle,
    bffPredictionController.vlmExtractJson
);
/**
 * @swagger
 * /bff/predict/chat/{historyId}:
 *   post:
 *     summary: "(BFF) Trò chuyện với AI về một tài liệu"
 *     tags: [BFF-Prediction]
 *     description: Gửi một tin nhắn để hỏi AI về một tài liệu cụ thể.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: historyId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID của lịch sử dự đoán để trò chuyện.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               message:
 *                 type: string
 *                 description: Nội dung câu hỏi của người dùng.
 *             example:
 *               message: "Giống chó này có thân thiện với trẻ em không?"
 *     responses:
 *       200:
 *         description: AI trả lời thành công.
 *       401:
 *         description: Unauthorized.
 */
router.post(
    "/chat/:historyId",
    authMiddleware,
    validate(ChatSchema),
    bffPredictionController.chatWithAI
);

/**
 * @swagger
 * /bff/predict/chat/{historyId}/history:
 *   get:
 *     summary: "(BFF) Lấy lịch sử trò chuyện về một tài liệu"
 *     tags: [BFF-Prediction]
 *     description: Lấy toàn bộ lịch sử chat cho một phiên trò chuyện cụ thể.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: historyId
 *         required: true
 *         schema:
 *           type: string
 *         description: ID của lịch sử dự đoán.
 *     responses:
 *       200:
 *         description: Trả về lịch sử chat thành công.
 */
router.get(
    "/chat/:historyId/history",
    authMiddleware,
    bffPredictionController.getChatHistory
);



// --- CÁC ROUTE KHÁC ---

/**
 * @swagger
 * /bff/predict/{id}/feedback:
 *   post:
 *     summary: "(BFF) Gửi phản hồi cho một dự đoán"
 *     tags: [BFF-Prediction]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       201:
 *         description: Gửi phản hồi thành công.
 */
router.post("/:id/feedback", authMiddleware, validate(FeedbackSchema), bffPredictionController.submitFeedback);

/**
 * @swagger
 * /bff/predict/history:
 *   get:
 *     summary: "(BFF) Lấy lịch sử dự đoán của người dùng"
 *     tags: [BFF-Prediction]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Lấy lịch sử thành công.
 */
router.get("/history", authMiddleware, bffPredictionController.getPredictionHistory);
router.get("/history/media/:mediaId", authMiddleware, bffPredictionController.getLatestHistoryByMedia);

/**
 * @swagger
 * /bff/predict/history/{id}:
 *   get:
 *     summary: "(BFF) Lấy chi tiết một lịch sử dự đoán"
 *     tags: [BFF-Prediction]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200:
 *         description: Lấy chi tiết thành công.
 */
router.get("/history/:id", authMiddleware, bffPredictionController.getPredictionHistoryById);
router.put("/history/:id", authMiddleware, bffPredictionController.updatePredictionHistory);

/**
 * @swagger
 * /bff/predict/status/{id}:
 *   get:
 *     summary: "(BFF) Lấy trạng thái xử lý dự đoán"
 *     tags: [BFF-Prediction]
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Trả về trạng thái xử lý. }
 */
router.get("/status/:id", authMiddleware, bffPredictionController.getPredictionStatus);

/**
 * @swagger
 * /bff/predict/history/{id}:
 *   delete:
 *     summary: "(BFF) Xóa một lịch sử dự đoán"
 *     tags: [BFF-Prediction]
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       200: { description: Xóa thành công. }
 */
router.delete("/history/:id", authMiddleware, bffPredictionController.deletePredictionHistory);

/**
 * @swagger
 * /bff/predict/url:
 *   post:
 *     summary: "(BFF) Dự đoán từ URL ảnh"
 *     tags: [BFF-Prediction]
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               url: { type: string }
 *     responses:
 *       200: { description: "Dự đoán thành công." }
 */
router.post(
    "/url",
    authMiddleware,
    validate(PredictUrlSchema),
    bffPredictionController.predictUrl
);

/**
 * @swagger
 * /bff/predict/config:
 *   get:
 *     summary: "(BFF) Lấy cấu hình AI Service"
 *     tags: [BFF-Prediction]
 *     responses:
 *       200: { description: "Thành công." }
 */
router.get(
    "/config",
    authMiddleware,
    bffPredictionController.getConfig
);

/**
 * @swagger
 * /bff/predict/metrics:
 *   get:
 *     summary: "(BFF) Lấy thông số Logs và Metrics từ AI Service"
 *     tags: [BFF-Prediction]
 *     responses:
 *       200: { description: "Thành công." }
 */
router.get(
    "/metrics",
    authMiddleware,
    bffPredictionController.getMetrics
);

router.get(
    "/field-eval/sample",
    authMiddleware,
    bffPredictionController.getFieldEvalSample
);

router.post(
    "/field-eval/evaluate",
    authMiddleware,
    bffPredictionController.evaluateFieldMapping
);

router.get(
    "/field-eval/ground-truth",
    authMiddleware,
    bffPredictionController.getFieldEvalGroundTruthIndex
);

router.get(
    "/field-eval/ground-truth/:sampleId",
    authMiddleware,
    bffPredictionController.getFieldEvalGroundTruthSample
);

/**
 * @swagger
 * /bff/predict/settings:
 *   get:
 *     summary: "(BFF) Lấy cấu hình hệ thống (Engines, Defaults)"
 *     tags: [BFF-Prediction]
 *     responses:
 *       200: { description: "Thành công." }
 */
router.get(
    "/settings",
    authMiddleware,
    bffPredictionController.getSystemSettings
);

/**
 * @swagger
 * /bff/predict/log:
 *   post:
 *     summary: "(BFF) Ghi log lỗi từ frontend"
 *     tags: [BFF-Prediction]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               level: { type: string, enum: [INFO, WARN, ERROR] }
 *               message: { type: string }
 *               context: { type: object }
 *               url: { type: string }
 *     responses:
 *       204: { description: "Log captured." }
 */
router.post(
    "/log",
    authMiddleware,
    bffPredictionController.logFrontendError
);

/**
 * @swagger
 * /bff/predict/debug/log-frontend:
 *   post:
 *     summary: "(BFF) [DEBUG] Ghi nhận dữ liệu frontend nhận được"
 *     tags: [BFF-Prediction]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               data: { type: object }
 *     responses:
 *       200: { description: "Log captured." }
 */
router.post(
    "/debug/log-frontend",
    authMiddleware,
    bffPredictionController.saveFrontendDebugLog
);

export default router;
