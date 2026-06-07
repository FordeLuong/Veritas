import { Request, Response, NextFunction } from "express";
import fs from "fs";
import FormData from "form-data";
import axios from "axios";
import path from "path";
import WebSocket from "ws";
import { Types } from "mongoose";
import { predictionService } from "@modules/prediction/services/prediction.service";
import { saveFileToLocal } from "@shared/utils/media.util";
import { BadRequestError, NotFoundError } from "@shared/errors";
import { transformMediaURLs } from "@shared/utils/media.util";
import { feedbackService } from "@modules/feedback/services/feedback.service";
import { userService } from "@modules/user/services/user.service";
import { logger } from "@shared/utils/logger.util";
import { predictionHistoryService } from "../services/prediction_history.service";
import { PredictionHistoryModel } from "../models/prediction_history.model";
import {
  askGemini,
  getChatHistory as getGeminiChatHistory,
} from "@shared/services/geminiAI.service";
import { redisClient } from "@shared/utils/redis.util";
import { REDIS_KEYS } from "@shared/constants/redis.constants";
import { PREDICTION_SOURCES } from "@shared/constants/prediction.constants";
import { UserDoc } from "@modules/user/models/user.model";
import { MediaModel } from "@modules/medias/models/medias.model";
import { DirectoryModel } from "@modules/medias/models/directory.model";
import { DirectoryService } from "@modules/medias/services/directory.service";
interface PredictionItem {
  class: string;
  confidence: number;
  box: number[];
}
function createEnrichedInfo(
  docInfo: any | null | undefined
) {
  if (!docInfo) return null;
  return { ...docInfo };
}

async function handlePredictionAndEnrichment(
  req: Request,
  predictionPromise: Promise<any>,
  source: (typeof PREDICTION_SOURCES)[keyof typeof PREDICTION_SOURCES],
  userId?: string
) {
  const lang =
    req.headers["accept-language"]?.split(",")[0].toLowerCase() === "vi"
      ? "vi"
      : "en";
  const predictionResult = await predictionPromise;
  if (!predictionResult)
    throw new NotFoundError("Prediction result could not be created or found.");
  const predictionsArray: any[] = Array.isArray(
    predictionResult.extracted_data
  )
    ? predictionResult.extracted_data
    : [];
  const detections = predictionsArray.map((p: any) => {
    return {
      detectedType: p.class || p.document_type,
      confidence: p.confidence,
      boundingBox: {
        x: p.box?.[0] || 0,
        y: p.box?.[1] || 0,
        width: p.box?.[2] ? p.box[2] - p.box[0] : 0,
        height: p.box?.[3] ? p.box[3] - p.box[1] : 0,
      },
      info: createEnrichedInfo(null),
    };
  });
  const collectionStatus = null;
  const predictionObject = predictionResult.toObject
    ? predictionResult.toObject()
    : predictionResult;
  const transformedPrediction = transformMediaURLs(req, predictionObject);

  let processedMediaUrl = transformedPrediction.processedMediaUrl;
  if (!processedMediaUrl && predictionResult.processed_base64) {
    const mimeType = 'image/jpeg';
    processedMediaUrl = `data:${mimeType};base64,${predictionResult.processed_base64}`;
  }

  return {
    predictionId: transformedPrediction.predictionId || transformedPrediction.id,
    processedMediaUrl: processedMediaUrl,
    detections: detections,
    collectionStatus: collectionStatus,
  };
}
export const bffPredictionController = {
  predictImage: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user as UserDoc | undefined;
      const userId = user?._id as Types.ObjectId | undefined;
      const file = req.file;
      if (!file) throw new BadRequestError("Không có file nào được cung cấp.");
      
      const startTime = Date.now();
      logger.info(`[Timing] [BFF] Request received for image prediction. User: ${userId || 'Guest'}`);

      // NEW: Support synchronous prediction for immediate UI feedback if requested
      const isSync = req.query.sync === 'true' || req.body.sync === 'true' || true; // Default to sync for single image in this phase

      if (isSync) {
        // Extract options from body
        // Default engine to 'hybrid' (best accuracy) and refine to true
        // to match Streamlit behavior. Previously missing defaults caused
        // the AI service to fall back to 'easyocr' (weakest engine).
        const options = {
          engine: req.body.engine || req.body.ocr_engine || 'hybrid',
          refine: req.body.refine !== undefined ? (req.body.refine === 'true' || req.body.refine === true) : true,
          preprocess: req.body.preprocess !== 'false' && req.body.preprocess !== false,
          use_blur: req.body.use_blur === 'true' || req.body.use_blur === true,
          use_adaptive: req.body.use_adaptive === 'true' || req.body.use_adaptive === true,
          use_invert: req.body.use_invert === 'true' || req.body.use_invert === true,
          blur_kernel: req.body.blur_kernel ? Number(req.body.blur_kernel) : undefined,
          adaptive_block_size: req.body.adaptive_block_size ? Number(req.body.adaptive_block_size) : undefined,
          adaptive_c: req.body.adaptive_c ? Number(req.body.adaptive_c) : undefined,
          custom_refine_prompt: req.body.custom_refine_prompt,
          custom_fallback_prompt: req.body.custom_fallback_prompt
        };

        const result = await predictionService.makeEphemeralPrediction(file, userId, options);
        const processingTime = Date.now() - startTime;
        
        const responseData = {
          success: true,
          processingTime,
          data: {
            type: result.predictions[0]?.document_type || 'other',
            trustScore: (result.predictions[0]?.confidence || 0.95) * 100,
            validationFlags: [],
            extractedData: result.predictions[0]?.extracted_data || result.predictions[0] || {},
            rawText: result.predictions[0]?.raw_text || result.raw_text || '',
            confidence: result.predictions[0]?.confidence || 1.0,
            processedMediaBase64: result.processed_media_base64,
            mediaId: result.mediaId.toString(),
            predictionId: result.predictionId.toString(),
            mediaUrl: result.mediaPath // Shared utils will transform this to full URL if needed
          }
        };

        // DEBUG LOGGING: Save backend to-frontend output to file
        try {
          const debugDir = path.join(process.cwd(), "..", "debug_logs");
          if (!fs.existsSync(debugDir)) fs.mkdirSync(debugDir, { recursive: true });
          fs.writeFileSync(
            path.join(debugDir, "backend_output.json"),
            JSON.stringify(responseData, null, 2),
            "utf-8"
          );
          logger.info(`[DEBUG] Saved backend output to debug_logs/backend_output.json`);
        } catch (de) {
          logger.error(`[DEBUG] Failed to save backend output: ${de}`);
        }

        return res.status(200).json(responseData);
      }

      // Default Op: Async via Queue
      const result = await predictionService.makePrediction(userId, file, "image", req);
      res.status(202).json({
        success: true,
        predictionId: result.predictionId,
        status: result.status,
        message: "Ảnh đang được xử lý ngầm."
      });
    } catch (error) {
      next(error);
    }
  },

  compareDocuments: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user as UserDoc | undefined;
      const userId = user?._id as Types.ObjectId | undefined;
      const files = req.files as Express.Multer.File[];
      if (!files || files.length < 2) throw new BadRequestError("Cần ít nhất 2 file để so sánh.");

      const formData = new FormData();
      formData.append("file_a", fs.createReadStream(files[0].path));
      formData.append("file_b", fs.createReadStream(files[1].path));
      if (req.body.ocr_engine) formData.append("ocr_engine", req.body.ocr_engine);

      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      const response = await axios.post(`${aiServiceUrl}/api/v1/document/compare`, formData, {
        headers: { ...formData.getHeaders() }
      });

      // SAVE PERSISTENTLY (AS REQUESTED)
      const persistedMedias = [];
      const userDir = userId ? await DirectoryModel.findOne({ creator_id: userId, parent_id: null }) : null;
      const directory_id = userDir ? (await DirectoryService.ensureDirectory("My Documents", userDir._id.toString(), userId as any))._id : undefined;

      for (const f of files) {
        const public_id = `compare_${Date.now()}_${Math.random().toString(36).substring(7)}`;
        const saveRes = await saveFileToLocal(f.path, public_id, 'public/uploads/documents', 'image', userId ? 'private' : 'public');
        if (path.extname(f.originalname).toLowerCase() === '.pdf') {
          logger.info(
            `[PDF_FILE] compareDocuments:file_saved originalName=${f.originalname} tempPath=${f.path} mediaPath=${saveRes.secure_url}`
          );
        }
        
        const newMedia = await MediaModel.create({
          name: f.originalname,
          mediaPath: saveRes.secure_url,
          creator_id: userId,
          directory_id,
          type: 'image',
          vectorPointIds: []
        });
        if (path.extname(f.originalname).toLowerCase() === '.pdf') {
          logger.info(
            `[PDF_FILE] compareDocuments:media_created mediaId=${newMedia._id.toString()} mediaPath=${saveRes.secure_url}`
          );
        }
        persistedMedias.push(newMedia);

        // Clean up temp multer file
        try { fs.unlinkSync(f.path); } catch (e) {}
      }

      res.status(200).json({
        success: true,
        result: {
          doc1Id: files[0].originalname,
          doc2Id: files[1].originalname,
          doc1MediaId: persistedMedias[0]?._id,
          doc2MediaId: persistedMedias[1]?._id,
          differences: response.data.comparison || [],
          similarityScore: response.data.similarity_score || 0,
          htmlDiff: response.data.html_diff || ""
        }
      });
    } catch (error: any) {
      if (req.files) {
        (req.files as Express.Multer.File[]).forEach(f => {
          try { fs.unlinkSync(f.path) } catch (e) {}
        });
      }
      if (error.response) {
        return res.status(error.response.status).json(error.response.data);
      }
      next(error);
    }
  },

  preprocessImage: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const file = req.file;
      if (!file) throw new BadRequestError("Không có file nào được cung cấp.");

      const formData = new FormData();
      formData.append("file", fs.createReadStream(file.path));
      
      // Chuyển tiếp các tham số form-data
      const fields = ["steps", "blur_kernel", "adaptive_block_size", "adaptive_c", "use_blur", "use_adaptive", "use_invert"];
      fields.forEach(field => {
        if (req.body[field] !== undefined) {
          formData.append(field, req.body[field]);
        }
      });

      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      const response = await axios.post(`${aiServiceUrl}/api/v1/image/preprocess`, formData, {
        headers: { ...formData.getHeaders() }
      });

      try { fs.unlinkSync(file.path); } catch (e) {}

      res.status(200).json(response.data);
    } catch (error: any) {
      if (req.file) {
        try { fs.unlinkSync(req.file.path) } catch (e) {}
      }
      if (error.response) {
        return res.status(error.response.status).json(error.response.data);
      }
      next(error);
    }
  },

  validateDocument: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      const response = await axios.post(`${aiServiceUrl}/api/v1/document/validate`, req.body);
      
      res.status(200).json({
        success: true,
        validation: {
          is_valid: response.data.validation?.is_valid ?? true,
          trust_score: response.data.validation?.trust_score ?? 100,
          flags: response.data.validation?.flags ?? [],
          summary: response.data.validation?.summary ?? "Dữ liệu hợp lệ"
        }
      });
    } catch (error: any) {
      if (error.response) {
        return res.status(error.response.status).json(error.response.data);
      }
      next(error);
    }
  },

  vlmExtractJson: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user as UserDoc | undefined;
      const userId = user?._id as Types.ObjectId | undefined;
      const file = req.file;
      if (!file) throw new BadRequestError("Không có file nào được cung cấp.");
      
      const userDir = userId ? await DirectoryModel.findOne({ creator_id: userId, parent_id: null }) : null;
      const directory_id = userDir ? (await DirectoryService.ensureDirectory("My Documents", userDir._id.toString(), userId as any))._id : undefined;
      const public_id = `vlm_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      const saveRes = await saveFileToLocal(file.path, public_id, 'public/uploads/documents', 'image', userId ? 'private' : 'public');
      if (path.extname(file.originalname).toLowerCase() === '.pdf') {
        logger.info(
          `[PDF_FILE] vlmExtractJson:file_saved originalName=${file.originalname} tempPath=${file.path} mediaPath=${saveRes.secure_url}`
        );
      }
      
      const formData = new FormData();
      formData.append("file", fs.createReadStream(file.path));
      if (req.body.prompt) formData.append("prompt", req.body.prompt);

      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      const response = await axios.post(`${aiServiceUrl}/api/v1/vlm/extract_json`, formData, {
        headers: { ...formData.getHeaders() }
      });

      const vectorPointIds = response.data.vector_point_ids || [];

      const newMedia = await MediaModel.create({
        name: file.originalname,
        mediaPath: saveRes.secure_url,
        creator_id: userId,
        directory_id,
        type: 'image',
        vectorPointIds: vectorPointIds
      });
      if (path.extname(file.originalname).toLowerCase() === '.pdf') {
        logger.info(
          `[PDF_FILE] vlmExtractJson:media_created mediaId=${newMedia._id.toString()} mediaPath=${saveRes.secure_url}`
        );
      }

      try { fs.unlinkSync(file.path); } catch (e) {}

      res.status(200).json({
        ...response.data,
        mediaId: newMedia._id.toString()
      });
    } catch (error: any) {
      if (req.file) {
        try { fs.unlinkSync(req.file.path) } catch (e) {}
      }
      if (error.response) {
        return res.status(error.response.status).json(error.response.data);
      }
      next(error);
    }
  },

  convertAddress: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      const response = await axios.post(`${aiServiceUrl}/api/v1/address/convert`, req.body);

      res.status(200).json(response.data);
    } catch (error: any) {
      if (error.response) {
        return res.status(error.response.status).json(error.response.data);
      }
      next(error);
    }
  },

  predictUrl: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user as UserDoc | undefined;
      const userId = user?._id as Types.ObjectId | undefined;
      const { url } = req.body;
      const startTime = Date.now();

      if (!url) throw new BadRequestError("URL không được để trống.");

      const predictionPromise = predictionService.makeUrlPrediction(
        userId,
        url,
        req
      );

      const data = await handlePredictionAndEnrichment(
        req,
        predictionPromise,
        PREDICTION_SOURCES.URL_INPUT,
        userId?.toString()
      );

      const duration = Date.now() - startTime;
      logger.info(`[PERF] BFF | Type: url | Total: ${duration}ms`);

      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },
  predictBatch: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user as UserDoc | undefined;
      const userId = user?._id as Types.ObjectId | undefined;
      const lang =
        req.headers["accept-language"]?.split(",")[0].toLowerCase() === "vi"
          ? "vi"
          : "en";
      const files = req.files as Express.Multer.File[];
      const startTime = Date.now();

      if (!files || files.length === 0) {
        throw new BadRequestError("Không có file nào được cung cấp.");
      }

      // Extract options from body (same defaults as single predict)
      const options = {
        engine: req.body.engine || req.body.ocr_engine || 'hybrid',
        refine: req.body.refine !== undefined ? (req.body.refine === 'true' || req.body.refine === true) : true,
        preprocess: req.body.preprocess !== 'false' && req.body.preprocess !== false,
        use_blur: req.body.use_blur === 'true' || req.body.use_blur === true,
        use_adaptive: req.body.use_adaptive === 'true' || req.body.use_adaptive === true,
        use_invert: req.body.use_invert === 'true' || req.body.use_invert === true,
        blur_kernel: req.body.blur_kernel ? Number(req.body.blur_kernel) : undefined,
        adaptive_block_size: req.body.adaptive_block_size ? Number(req.body.adaptive_block_size) : undefined,
        adaptive_c: req.body.adaptive_c ? Number(req.body.adaptive_c) : undefined,
        custom_refine_prompt: req.body.custom_refine_prompt,
        custom_fallback_prompt: req.body.custom_fallback_prompt
      };

      const batchPredictionResults =
        await predictionService.makeBatchPredictions(userId, files, req, options);
      const results = batchPredictionResults.map((predictionResult) => {
        const transformedPrediction = transformMediaURLs(
          req,
          predictionResult.toObject()
        );
        const detections = transformedPrediction.predictions?.map((p: any) => {
          return {
            detectedType: p.class || p.document_type,
            confidence: p.confidence,
            boundingBox: null,
            info: createEnrichedInfo(null),
          };
        });
        return {
          predictionId: transformedPrediction.id,
          originalFilename:
            (transformedPrediction.media as any)?.name || "unknown",
          processedMediaUrl: transformedPrediction.processedMediaUrl,
          detections: detections,
          collectionStatus: null,
        };
      });

      const duration = Date.now() - startTime;
      logger.info(`[PERF] BFF | Type: batch | Count: ${files.length} | Total: ${duration}ms`);

      res.status(200).json(results);
    } catch (error) {
      next(error);
    }
  },
  submitFeedback: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as any).user?._id;
      const { id: prediction_id } = req.params;
      const { user_submitted_label, notes, isCorrect } = req.body;
      const predictionHistory =
        await predictionHistoryService.getHistoryByIdForUser(
          userId,
          prediction_id
        );
      if (!predictionHistory) {
        throw new NotFoundError("Không tìm thấy lịch sử dự đoán.");
      }
      const file_path = (predictionHistory.media as any)?.path;
      const feedback = await feedbackService.submitFeedback(userId, {
        prediction_id,
        isCorrect,
        user_submitted_label,
        notes,
        file_path,
      });
      res.status(201).json({
        feedbackId: feedback._id,
        message: "Feedback submitted successfully",
      });
    } catch (error) {
      next(error);
    }
  },
  deletePredictionHistory: async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const userId = (req as any).user!._id;
      const { id: historyId } = req.params;
      const result = await predictionHistoryService.deleteHistoryForUser(
        userId,
        historyId
      );
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  },
  getPredictionHistory: async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const userId = (req as any).user!._id;
      const lang =
        req.headers["accept-language"]?.split(",")[0].toLowerCase() === "vi"
          ? "vi"
          : "en";
      const { page = 1, limit = 10 } = req.query;
      const historyResult = await predictionHistoryService.getHistoryForUser(
        userId,
        {
          page: Number(page),
          limit: Number(limit),
        }
      );
      const enrichedData = historyResult.histories.map((historyItem) => {
        const item = transformMediaURLs(req, historyItem.toObject());
        return {
          id: item.id,
          predictionId: item.id, // Compatibility
          processedMediaUrl: item.processedMediaUrl,
          modelUsed: item.modelUsed,
          isCorrect: item.isCorrect,
          createdAt: item.createdAt,
          updatedAt: item.updatedAt,
          document_type: item.document_type || "Unknown",
          documentType: item.document_type || "Unknown", // Compatibility
          extracted_data: item.extracted_data || {},
          confidence: item.extracted_data?.confidence || item.extracted_data?.type_confidence || 1.0,
          // Top-level compatibility fields
          filename: item.media?.name || "Unnamed",
          fileName: item.media?.name || "Unnamed",
          name: item.media?.name || "Unnamed",
          mediaUrl: item.media?.mediaUrl || item.mediaUrl,
          imageUrl: item.media?.mediaUrl || item.mediaUrl, // Legacy/Alt
          media: {
            name: item.media?.name || "N/A",
            mediaUrl: item.media?.mediaUrl || item.mediaUrl,
            type: item.media?.type,
          },
          source: item.source,
        };
      });
      res.status(200).json({
        histories: enrichedData,
        total: historyResult.total,
        page: historyResult.page,
        limit: historyResult.limit,
        totalPages: historyResult.totalPages,
      });
    } catch (error) {
      next(error);
    }
  },
  getPredictionHistoryById: async (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    try {
      const { id: historyId } = req.params;
      const user = (req as any).user as UserDoc | undefined;
      const userId = user?._id;
      const lang =
        req.query.lang === "vi" || req.query.lang === "en"
          ? (req.query.lang as "vi" | "en")
          : "en";

      let historyItem: any = null;
      // DIRECT FETCH (No Blocking Loop)
      if (userId) {
        // Nếu là User đăng nhập, CHỈ được xem history của chính mình
        historyItem = await predictionHistoryService.getHistoryByIdForUser(userId, historyId);
      } else {
        // Nếu là Guest, lấy history
        historyItem = await predictionHistoryService.getHistoryById(historyId);
        // BẢO MẬT: Nếu history này thuộc về một User nào đó, Guest KHÔNG được quyền xem
        if (historyItem?.user) {
          throw new NotFoundError("Access denied. This prediction belongs to a registered user.");
        }
      }

      if (!historyItem)
        throw new NotFoundError("Prediction history not found.");

      // -----------------------------------------------------------------------
      // OPTIMIZATION: If MongoDB extracted_data is empty but we have vectorPointIds, 
      // fetch the full payload from Qdrant (Source of Truth)
      if ((!historyItem.extracted_data || Object.keys(historyItem.extracted_data).length === 0) && 
          historyItem.vectorPointIds && historyItem.vectorPointIds.length > 0) {
        try {
          const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
          const pointId = historyItem.vectorPointIds[0];
          const qdrantRes = await axios.get(`${aiServiceUrl}/api/v1/document/point/${pointId}`);
          if (qdrantRes.data && qdrantRes.data.status === 'success') {
            historyItem.extracted_data = qdrantRes.data.data.extracted_data;
            // Also sync raw_text if available
            if (qdrantRes.data.data.raw_text) {
                historyItem = { ...historyItem, raw_text: qdrantRes.data.data.raw_text };
            }
          }
        } catch (err) {
          logger.warn(`[BFF History] Failed to fetch Qdrant payload for ${historyId}: ${(err as any).message}`);
        }
      }

      const transformedPrediction = transformMediaURLs(req, historyItem.toObject ? historyItem.toObject() : historyItem);

      transformedPrediction.document_type = transformedPrediction.document_type || "Unknown";
      transformedPrediction.extracted_data = transformedPrediction.extracted_data || {};
      
      res.status(200).json({
        message: "Lấy chi tiết lịch sử dự đoán thành công.",
        history: transformedPrediction,
      });
    } catch (error) {
      next(error);
    }
  },
  updatePredictionHistory: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id: historyId } = req.params;
      const { extracted_data } = req.body;
      const userId = (req as any).user?._id ? new Types.ObjectId((req as any).user._id) : undefined;

      const updatedHistory = await predictionHistoryService.updateExtractedData(
        historyId,
        extracted_data,
        userId
      );

      // Clear any chat redis session for this context to force loading the fresh data on subsequent chat queries
      if (redisClient) {
        const contextId = updatedHistory.media ? updatedHistory.media.toString() : historyId;
        const chatRedisKeyUser = `${REDIS_KEYS.CHAT_SESSION_PREFIX}user:${userId || 'anon'}:${contextId}`;
        const chatRedisKeyAnon = `${REDIS_KEYS.CHAT_SESSION_PREFIX}anon:${contextId}`;
        await redisClient.del(chatRedisKeyUser).catch(() => {});
        await redisClient.del(chatRedisKeyAnon).catch(() => {});
        logger.info(`[BFF UpdateHistory] Cleared chat redis keys for history context: ${contextId}`);
      }

      res.status(200).json({
        success: true,
        message: "Cập nhật dữ liệu trích xuất thành công.",
        history: updatedHistory,
      });
    } catch (error) {
      next(error);
    }
  },
  getPredictionStatus: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;

      // 2. If not in MongoDB, it might be a Qdrant point_id
      try {
        const AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://localhost:8000";
        const response = await axios.get(`${AI_SERVICE_URL}/api/v1/document/point/${id}`);
        if (response.data && response.data.status === 'success') {
          return res.status(200).json({
            status: 'completed',
            data: response.data.data,
            success: true
          });
        }
      } catch (err) {
        // AI service might not have it either
      }

      // 3. Check async batch processor status
      const status = await predictionService.getPredictionStatus(id);
      res.status(200).json(status);
    } catch (error) {
      next(error);
    }
  },

  getDocumentByPointId: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { pointId } = req.params;
      const aiServiceUrl = process.env.AI_SERVICE_URL || 'http://localhost:8000';
      
      logger.info(`[BFF Prediction] Fetching document context for point ${pointId} from AI Service`);
      
      const response = await axios.get(`${aiServiceUrl}/api/v1/document/point/${pointId}`);
      
      if (response.data && response.data.status === 'success') {
        const data = response.data.data;
        res.status(200).json({
          success: true,
          data: {
            extracted_data: data.extracted_data,
            raw_text: data.raw_text,
            document_type: data.doc_type,
            doc_name: data.doc_name
          }
        });
      } else {
        res.status(404).json({ success: false, message: 'Document context not found' });
      }
    } catch (error: any) {
      logger.error(`[BFF Prediction] Failed to fetch point ${req.params.pointId}: ${error.message}`);
      // Return 404 instead of 500 if AI service says not found
      if (error.response?.status === 404) {
        return res.status(404).json({ success: false, message: 'Point not found in Qdrant' });
      }
      next(error);
    }
  },
  // Video and Stream logic removed
  chatWithAI: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = (req as any).user as UserDoc | undefined;
      const { historyId } = req.params; // This can be a PredictionHistory ID or a Media ID
      const { message } = req.body;
      if (!message) throw new BadRequestError("Message is required.");

      const userId = user!._id!.toString();
      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";

      // 1. Resolve Document Context (Prediction vs Media)
      let media: any = null;
      let historyItem = null;
      
      // Try finding by Prediction History first
      if (Types.ObjectId.isValid(historyId)) {
        historyItem = await PredictionHistoryModel.findById(historyId).populate('media');
      }

      if (historyItem) {
        media = historyItem.media;
      } else {
        // Not a prediction ID or not found, try as a Media ID
        if (Types.ObjectId.isValid(historyId)) {
          media = await MediaModel.findById(historyId);
        }
      }

      // 2. Derive a unified context ID anchored to the physical media file
      // This ensures VLM and Gemini paths share the same Redis key
      const contextId = (media?._id || media?.id) ? (media._id || media.id).toString() : historyId;
      const chatRedisKey = `${REDIS_KEYS.CHAT_SESSION_PREFIX}user:${userId}:${contextId}`;
      let historyTuples: [string, string][] = [];

      if (redisClient) {
        const sessionStr = await redisClient.get(chatRedisKey);
        if (sessionStr) {
          const session = JSON.parse(sessionStr);
          const rawHistory = session.history || [];
          for (let i = 0; i < rawHistory.length; i += 2) {
            const userMsg = rawHistory[i]?.parts?.[0]?.text || "";
            const assistantMsg = rawHistory[i+1]?.parts?.[0]?.text || "";
            if (userMsg) historyTuples.push([userMsg, assistantMsg]);
          }
        }
      }

      if (!media) {
        if (!Types.ObjectId.isValid(historyId)) {
          logger.info(`[BFF Chat] ID is not ObjectId, using as doc_name fallback: ${historyId}`);
          return await bffPredictionController._callAIServiceChat(res, userId, contextId, historyId, message, historyTuples);
        }
        throw new NotFoundError("Document not found for chat session.");
      }

      // 3. Prepare RAG Context
      const doc_name = path.basename(media.mediaPath);

      // 4. INTENT DETECTION: Visual (VLM) vs Semantic (Gemini)
      const visualKeywords = [
        'mờ', 'rách', 'vết bẩn', 'ố vàng', 'nhàu', 'nát', 
        'con dấu', 'mộc đỏ', 'chữ ký', 'ký tươi', 
        'ảnh chụp', 'chất lượng', 'độ phân giải', 'nhòe'
      ];
      const isVisualQuery = visualKeywords.some(kw => message.toLowerCase().includes(kw));

      if (isVisualQuery) {
          logger.info(`[BFF Chat] Visual intent detected for: "${message}". Routing to VLM.`);
          return await bffPredictionController._callAIServiceChat(res, userId, contextId, doc_name, message, historyTuples);
      }

      // 5. SEMANTIC RAG FLOW (Gemini + Qdrant Context)
      logger.info(`[BFF Chat] Semantic intent detected for: "${message}". Routing to Gemini.`);
      
      let ocrContext = "";
      try {
          // Fetch relevant text segments from Qdrant using IDs from History (New Optimized Logic)
          const pointId = (historyItem?.vectorPointIds && historyItem.vectorPointIds.length > 0) 
            ? historyItem.vectorPointIds[0] 
            : (media?.vectorPointIds && media.vectorPointIds.length > 0) 
                ? media.vectorPointIds[0] 
                : historyId;
          
          const semanticRes = await axios.get(`${aiServiceUrl}/api/v1/document/semantic-query`, {
              params: { query: message, point_id: pointId, limit: 3 }
          });
          
          if (semanticRes.data?.status === 'success' && semanticRes.data.data) {
              ocrContext = semanticRes.data.data
                  .map((item: any) => `[Vùng ${item.label}]: ${item.text}`)
                  .join("\n");
          }
      } catch (se: any) {
          logger.warn(`[BFF Chat] Failed to fetch semantic context: ${se.message}`);
      }

      const geminiRes = await askGemini(
          historyId,
          message,
          (req.query.lang as any) || "vi",
          userId,
          undefined,
          ocrContext
      );

      return res.status(200).json({ 
          success: true, 
          message: geminiRes.reply, 
          conversationId: contextId 
      });
    } catch (error: any) {
      next(error);
    }
  },

  _callAIServiceChat: async (
    res: Response,
    userId: string,
    contextId: string,
    doc_name: string,
    message: string,
    historyTuples: [string, string][]
  ) => {
    try {
      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      const chatRedisKey = `${REDIS_KEYS.CHAT_SESSION_PREFIX}user:${userId}:${contextId}`;

      // Call Local AI Service Chat API (File-less / RAG mode)
      const formData = new FormData();
      formData.append("doc_name", doc_name);
      formData.append("prompt", message);
      formData.append("history", JSON.stringify(historyTuples));
      formData.append("engine", "vintern_vlm");

      // Try to get point_id from Prediction History first
      if (Types.ObjectId.isValid(contextId)) {
          const historyForPoint = await PredictionHistoryModel.findById(contextId);
          const pointId = (historyForPoint?.vectorPointIds && historyForPoint.vectorPointIds.length > 0) 
            ? historyForPoint.vectorPointIds[0] 
            : null;
          
          if (pointId) {
            formData.append("point_id", pointId);
          } else {
            // Fallback to media (for legacy support during migration)
            const mediaForPoint = await MediaModel.findById(contextId);
            // Since we removed vectorPointIds from MediaModel, this is just for safety 
            // if contextId happens to be a Media ID.
          }
      } else {
          // If it's a UUID/Name, pass it as point_id to the AI service to try semantic search
          formData.append("point_id", contextId);
      }

      const aiResponse = await axios.post(`${aiServiceUrl}/api/v1/vlm/chat`, formData, {
        headers: { ...formData.getHeaders() }
      });

      const reply = aiResponse.data.response || "No response from AI Service.";

      // 5. Update Redis Session
      if (redisClient) {
        const sessionStr = await redisClient.get(chatRedisKey);
        let session = sessionStr ? JSON.parse(sessionStr) : { lang: 'vi', history: [] };
        
        session.history.push({ role: "user", parts: [{ text: message }] });
        session.history.push({ role: "model", parts: [{ text: reply }] });
        
        if (session.history.length > 22) {
          session.history = session.history.slice(-20);
        }

        await redisClient.set(chatRedisKey, JSON.stringify(session), {
          EX: 86400 * 7,
        });
      }

      return res.status(200).json({ 
        success: true, 
        message: reply, 
        conversationId: contextId 
      });
    } catch (error: any) {
      const errorMsg = error.response?.data?.detail || error.message;
      logger.error("[BFF Chat] AI Service Error:", errorMsg);
      return res.status(500).json({ success: false, error: errorMsg });
    }
  },

  getConfig: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      const response = await fetch(`${aiServiceUrl}/api/v1/config`);
      if (!response.ok) {
        throw new Error(`AI Service returned ${response.status}`);
      }
      const data = await response.json();
      res.status(200).json(data);
    } catch (error) {
      logger.error("[BFF Controller] Failed to fetch config from AI Service:", error);
      next(error);
    }
  },
  
  getMetrics: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      
      let metricsData: any = {
        documentsProcessed: 0,
        totalTokensUsed: 0,
        averageProcessingTime: 0,
        successRate: 100,
        commonDocumentTypes: {}
      };
      let recentLogs: any[] = [];

      try {
        const response = await fetch(`${aiServiceUrl}/api/v1/metrics`, {
          signal: AbortSignal.timeout(3000) // 3s timeout
        });
        
        if (response.ok) {
          const data = await response.json();
          metricsData = {
            documentsProcessed: data.metrics?.total_processed || 0,
            totalTokensUsed: data.metrics?.total_tokens || 0,
            averageProcessingTime: data.metrics?.avg_latency_ms || 0,
            successRate: data.metrics?.success_rate || 100,
            commonDocumentTypes: data.metrics?.document_types || {}
          };
          recentLogs = data.recent_logs || [];
        } else {
          logger.warn(`[BFF Metrics] AI Service returned non-OK status: ${response.status}`);
        }
      } catch (connErr) {
        logger.warn(`[BFF Metrics] AI Service unreachable: ${connErr instanceof Error ? connErr.message : String(connErr)}`);
      }

      res.status(200).json({
        success: true,
        metrics: metricsData,
        recentLogs: recentLogs,
        aiServiceOnline: metricsData.documentsProcessed > 0 // Simple heuristic
      });
    } catch (error: any) {
      next(error);
    }
  },

  getFieldEvalSample: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      const rootKey = typeof req.query.root_key === "string" ? req.query.root_key : "";
      const query = rootKey ? `?root_key=${encodeURIComponent(rootKey)}` : "";

      const response = await fetch(`${aiServiceUrl}/api/v1/field-eval/sample${query}`, {
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(body || `AI Service returned ${response.status}`);
      }

      const data = await response.json();
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },

  evaluateFieldMapping: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      const response = await fetch(`${aiServiceUrl}/api/v1/field-eval/evaluate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req.body || {}),
        signal: AbortSignal.timeout(30000),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(body || `AI Service returned ${response.status}`);
      }

      const data = await response.json();
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },

  getFieldEvalGroundTruthIndex: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      const response = await fetch(`${aiServiceUrl}/api/v1/field-eval/ground-truth`, {
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(body || `AI Service returned ${response.status}`);
      }

      const data = await response.json();
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },

  getFieldEvalGroundTruthSample: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
      const sampleId = encodeURIComponent(req.params.sampleId);
      const response = await fetch(`${aiServiceUrl}/api/v1/field-eval/ground-truth/${sampleId}`, {
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        const body = await response.text().catch(() => "");
        throw new Error(body || `AI Service returned ${response.status}`);
      }

      const data = await response.json();
      res.status(200).json(data);
    } catch (error) {
      next(error);
    }
  },
  getChatHistory: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { historyId } = req.params;
      const user = (req as any).user as UserDoc | undefined;
      const userId = user?._id?.toString();
      const guestIdentifier = user
        ? undefined
        : (req as any).fingerprint?.hash || req.ip;
      const history = await getGeminiChatHistory(
        userId,
        guestIdentifier,
        historyId
      );
      res.status(200).json({ history });
    } catch (error) {
      next(error);
    }
  },

  getSystemSettings: async (req: Request, res: Response, next: NextFunction) => {
    try {
      // 1. Fetch config from AI service if possible
      let aiConfig: any = {};
      let aiServiceOnline = false;
      try {
        const aiServiceUrl = process.env.AI_SERVICE_URL || "http://localhost:8000";
        const aiResponse = await fetch(`${aiServiceUrl}/api/v1/config`, { 
          signal: AbortSignal.timeout(3000) 
        });
        if (aiResponse.ok) {
          aiConfig = await aiResponse.json();
          aiServiceOnline = true;
        }
      } catch (err) {
        logger.warn(`[BFF Settings] AI Service unreachable (${err instanceof Error ? err.message : String(err)}). Using local defaults.`);
      }

      const ocr_engines = [
        { id: "hybrid", label: "Veritas Hybrid (Best Accuracy)" },
        { id: "chandra", label: "Chandra OCR (Proprietary)" },
        { id: "florence_vlm", label: "Florence-2 VLM" },
        { id: "vintern_vlm", label: "Vintern-1B VLM" },
        { id: "glm", label: "GLM-4V" },
        { id: "easyocr", label: "EasyOCR (Baseline)" }
      ];

      const preprocessing_defaults = {
        useBlur: false,
        blurKernel: 3,
        useAdaptive: true,
        useInvert: false
      };

      const vlm_defaults = {
        refinePrompt: "Please extract all information from this document image in JSON format.",
        fallbackPrompt: "Explain what you see in this image",
        temperature: 0.2,
        topP: 0.95
      };

      res.status(200).json({
        status: "success",
        ocr_engines,
        preprocessing_defaults: aiConfig.preprocessing_defaults || preprocessing_defaults,
        vlm_defaults: aiConfig.vlm_defaults || vlm_defaults,
        aiServiceOnline: aiServiceOnline
      });
    } catch (error) {
      next(error);
    }
  },

  logFrontendError: async (req: Request, res: Response) => {
    const { level, message, context, url } = req.body;
    const user = (req as any).user;
    const logMsg = `[FRONTEND][${level || 'ERROR'}] ${message} | URL: ${url || 'N/A'} | User: ${user?.email || 'Guest'}`;
    
    if (level === 'ERROR' || !level) {
      logger.error(logMsg, context);
    } else if (level === 'WARN') {
      logger.warn(logMsg, context);
    } else {
      logger.info(logMsg, context);
    }

    res.status(204).send();
  },

  saveFrontendDebugLog: async (req: Request, res: Response) => {
    try {
      const { data } = req.body;
      const debugDir = path.join(process.cwd(), "..", "debug_logs");
      if (!fs.existsSync(debugDir)) fs.mkdirSync(debugDir, { recursive: true });
      fs.writeFileSync(
        path.join(debugDir, "frontend_output.json"),
        JSON.stringify(data, null, 2),
        "utf-8"
      );
      logger.info(`[DEBUG] Saved frontend report to debug_logs/frontend_output.json`);
      res.status(200).json({ success: true });
    } catch (error) {
      logger.error(`[DEBUG] Failed to save frontend report: ${error}`);
      res.status(500).json({ success: false });
    }
  },

  getLatestHistoryByMedia: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { mediaId } = req.params;
      const history = await PredictionHistoryModel.findOne({ media: mediaId })
        .sort({ createdAt: -1 })
        .lean();
      
      if (!history) {
        return res.status(404).json({ message: "No history found for this media", success: false });
      }

      res.status(200).json({
        data: history,
        success: true
      });
    } catch (error) {
      next(error);
    }
  }
};
