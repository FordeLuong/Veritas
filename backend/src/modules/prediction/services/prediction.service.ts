import { Request } from "express";
import { Types } from "mongoose";
import fs from "fs";
import path from "path";
import axios from "axios";
import sharp from "sharp";
import { AIModelService } from "@modules/ai_models/services/ai_models.service";
import { DirectoryModel } from "@modules/medias/models/directory.model";
import { MediaModel, MediaDoc } from "@modules/medias/models/medias.model";
import { PredictionHistoryModel, PredictionHistoryDoc } from "@modules/prediction/models/prediction_history.model";
import { UserDoc } from "@modules/user/models/user.model";
import { BadRequestError } from "@shared/errors";
import { logger } from "@shared/utils/logger.util";
import { saveFileToLocal } from "@shared/utils/media.util";
import { batchProcessor } from "@shared/utils/BatchProcessor.util";
import { uploadQueue, UploadJobData } from "@shared/utils/UploadQueue.util";
import { analyticsService } from "@modules/analytics/services/analytics.service";
import { AnalyticsEventName } from "@shared/constants/analytics.constants";
import { predictionQueue, PredictionJobData } from "@shared/utils/PredictionQueue.util";
import os from "os";
import { DirectoryService } from "@modules/medias/services/directory.service";
import { predictionNotifier } from "@shared/utils/predictionNotifier.util";

const AI_SERVICE_URL = process.env.AI_SERVICE_URL || "http://localhost:8000";

const PREDICTION_SOURCES = {
  IMAGE_UPLOAD: 'image_upload',
  URL_INPUT: 'url_input'
} as const;

const isPdfUpload = (fileNameOrPath?: string): boolean => {
  return path.extname(fileNameOrPath || '').toLowerCase() === '.pdf';
};

// Optimize image: Resize & Compress
const saveBase64ToLocal = async (base64Data: string, folder: string, resource_type: "image" = "image", access_mode?: "public" | "private"): Promise<string> => {
  const uploadDir = path.join(__dirname, '..', '..', folder);
  if (!fs.existsSync(uploadDir)) {
      fs.mkdirSync(uploadDir, { recursive: true });
  }
  const ext = 'jpg';
  const filename = `${Date.now()}_${Math.random().toString(36).substring(7)}.${ext}`;
  const fullPath = path.join(uploadDir, filename);

  const buffer = Buffer.from(base64Data, 'base64');
  await fs.promises.writeFile(fullPath, buffer);

  return `${folder.replace(/^\/+/, '')}/${filename}`;
};

const optimizeImage = async (filePath: string): Promise<Buffer> => {
  // PDF: return raw bytes (sharp doesn't support PDF)
  if (filePath.toLowerCase().endsWith('.pdf')) {
    return fs.promises.readFile(filePath);
  }

  // IMPORTANT: OCR accuracy depends heavily on image quality.
  // Previously we resized to 1024px + JPEG 85% which destroyed fine text details,
  // causing missing fields (chu_so_huu = null) and garbled text ("QSDD như giáo").
  // Now we preserve near-original quality for better OCR results.
  const image = sharp(filePath);
  const metadata = await image.metadata();

  const MAX_DIMENSION = 4096;

  if ((metadata.width && metadata.width > MAX_DIMENSION) || (metadata.height && metadata.height > MAX_DIMENSION)) {
    image.resize(MAX_DIMENSION, MAX_DIMENSION, { fit: 'inside', withoutEnlargement: true });
  }

  return image.jpeg({ quality: 95 }).toBuffer();
};

const normalizeAIResponse = (result: any) => {
  if (!result) return result;

  let normalized = { ...result };

  // Normalize top-level document_type if present
  if (normalized.document_type) {
    let type = normalized.document_type.toString().toLowerCase();
    if (type === 'id_document') type = 'identity';
    normalized.document_type = type;
  }

  // If handle extracted_data format (single document extract)
  if (!normalized.predictions && normalized.extracted_data) {
    normalized.predictions = [{
      document_type: normalized.document_type || 'other',
      confidence: normalized.type_confidence || 1.0,
      extracted_data: normalized.extracted_data,
      raw_text: normalized.raw_text || ''
    }];
  }

  // Normalize all prediction items in the array
  if (normalized.predictions && Array.isArray(normalized.predictions)) {
    normalized.predictions = normalized.predictions.map((p: any) => {
      let type = (p.document_type || 'other').toString().toLowerCase();
      if (type === 'id_document') type = 'identity';
      return {
        ...p,
        document_type: type
      };
    });
  }

  // Handle image base64 field naming differences
  if (!normalized.processed_media_base64 && normalized.images?.processed_b64) {
    normalized.processed_media_base64 = normalized.images.processed_b64;
  }

  return normalized;
};

export const predictionService = {
  processAsyncPrediction: async (data: PredictionJobData) => {
    const { predictionId, mediaId, userId, directoryId, filePath, fileOriginalName, fileType, modelName, startTime, analyticsData } = data;
    try {
      // 1. Optimize Image
      if (fileType !== 'image') throw new Error("Only images are supported for OCR.");
      
      const optimizedBuffer = await optimizeImage(filePath);
      
      // 2. Call AI
      const batchItem = {
        id: predictionId,
        userId: userId ? new Types.ObjectId(userId) : undefined,
        buffer: optimizedBuffer,
        originalName: fileOriginalName,
        mediaType: 'image' as const,
        resolve: () => { }, reject: () => { }
      };
      const predictionResult = await batchProcessor.add(batchItem);

      // 3. Update DB
      await PredictionHistoryModel.findByIdAndUpdate(predictionId, {
        extracted_data: predictionResult.predictions,
        processedMediaPath: "processing"
      });

      // 4. Save temp file
      const TEMP_UPLOAD_DIR = os.tmpdir();
      const processedMediaPathTemp = path.join(TEMP_UPLOAD_DIR, `processed_${predictionId}.txt`);
      await fs.promises.writeFile(processedMediaPathTemp, predictionResult.processed_media_base64 || "");

      // 5. Add to UploadQueue
      await uploadQueue.add('upload-job', {
        predictionId,
        mediaId: mediaId,
        predictionHistoryId: predictionId,
        userId,
        directoryId,
        filePath,
        fileOriginalName,
        fileType: 'image',
        predictionResult: { 
          predictions: predictionResult.predictions,
          vector_point_ids: predictionResult.vector_point_ids || []
        },
        processedMediaPathTemp,
        modelName,
        startTime,
        analyticsData
      }, { removeOnComplete: true });

      // 6. Notify via WebSocket
      predictionNotifier.notify(predictionId, 'completed', {
        status: 'completed',
        predictions: predictionResult.predictions
      });

    } catch (error) {
      logger.error(`[AsyncPrediction] Failed:`, error);
      await PredictionHistoryModel.findByIdAndUpdate(predictionId, {
        processedMediaPath: "failed"
      });
      predictionNotifier.notify(predictionId, 'failed', {
        status: 'failed',
        message: (error as any).message || "An error occurred during prediction."
      });
      if (fs.existsSync(filePath)) await fs.promises.unlink(filePath).catch(() => { });
    }
  },

  processBackgroundUpload: async (data: UploadJobData) => {
    const { predictionId, mediaId, predictionHistoryId, userId, directoryId, filePath, fileOriginalName, fileType, predictionResult, modelName, startTime, analyticsData, processedMediaPathTemp } = data;
    const bgStartTime = Date.now();

    try {
      if (isPdfUpload(fileOriginalName) || isPdfUpload(filePath)) {
        logger.info(
          `[PDF_FILE] processBackgroundUpload:start mediaId=${mediaId} predictionHistoryId=${predictionHistoryId} originalName=${fileOriginalName} tempPath=${filePath}`
        );
      }

      let processedMediaBase64: string | undefined;
      if (processedMediaPathTemp) {
        processedMediaBase64 = await fs.promises.readFile(processedMediaPathTemp, 'utf-8');
      }

      if (!processedMediaBase64) {
        throw new Error("Missing processed media data (Base64) for upload.");
      }

      const filenameWithoutExt = `${path.parse(fileOriginalName).name}_${startTime}`;

      const [originalPath, processedPath] = await Promise.all([
        saveFileToLocal(filePath, filenameWithoutExt, `public/uploads/images`, 'image', 'private')
          .then(res => res.secure_url),
        saveBase64ToLocal(
          processedMediaBase64,
          `public/processed/images`,
          'image',
          'private'
        )
      ]);

      await MediaModel.findByIdAndUpdate(mediaId, {
        mediaPath: originalPath,
        type: 'image',
      });

      if (isPdfUpload(fileOriginalName) || isPdfUpload(filePath)) {
        logger.info(
          `[PDF_FILE] processBackgroundUpload:media_updated mediaId=${mediaId} originalPath=${originalPath} processedPath=${processedPath}`
        );
      }

      const processingTime = Date.now() - startTime;

      await PredictionHistoryModel.findByIdAndUpdate(predictionHistoryId, {
        mediaPath: originalPath,
        processedMediaPath: processedPath,
        processingTime,
        vectorPointIds: predictionResult.vector_point_ids || []
      });

      if (isPdfUpload(fileOriginalName) || isPdfUpload(filePath)) {
        logger.info(
          `[PDF_FILE] processBackgroundUpload:history_updated predictionHistoryId=${predictionHistoryId} mediaPath=${originalPath}`
        );
      }

      const reqMock = {
        ip: analyticsData.ip,
        headers: { 'user-agent': analyticsData.userAgent }
      } as Request;

      analyticsService.trackEvent({
        eventName: userId ? AnalyticsEventName.SUCCESSFUL_PREDICTION : AnalyticsEventName.SUCCESSFUL_TRIAL,
        req: reqMock,
        eventData: { mediaType: 'image', filename: fileOriginalName },
        processingTime
      });

      logger.info(`[PredictionService] Background task complete for ID: ${predictionId} (${Date.now() - bgStartTime}ms)`);
    } catch (bgError) {
      if (isPdfUpload(fileOriginalName) || isPdfUpload(filePath)) {
        logger.error(
          `[PDF_FILE] processBackgroundUpload:failed mediaId=${mediaId} predictionHistoryId=${predictionHistoryId} error=${bgError instanceof Error ? bgError.message : String(bgError)}`
        );
      }
      logger.error(`[PredictionService] Background task failed for ID: ${predictionId}`, bgError);
      await PredictionHistoryModel.findByIdAndUpdate(predictionHistoryId, {
        processedMediaPath: "failed"
      });
    } finally {
      if (fs.existsSync(filePath)) await fs.promises.unlink(filePath).catch(() => { });
      if (processedMediaPathTemp && fs.existsSync(processedMediaPathTemp)) {
        await fs.promises.unlink(processedMediaPathTemp).catch(() => { });
      }
    }
  },

  getPredictionStatus: async (predictionId: string) => {
    return batchProcessor.getProgress(predictionId);
  },

  makeEphemeralPrediction: async (
    file: Express.Multer.File,
    userId: Types.ObjectId | undefined,
    options?: any
  ): Promise<any> => {
    if (!file) throw new BadRequestError("No file.");

    try {
      const optimizedBuffer = await optimizeImage(file.path);
      const tempId = new Types.ObjectId();
      const filenameWithoutExt = path.parse(file.originalname).name;

      // 1. Process with AI
      const result = await batchProcessor.add({
        id: tempId.toString(),
        userId: userId,
        buffer: optimizedBuffer,
        originalName: file.originalname,
        mediaType: 'image',
        options: options,
        resolve: () => { },
        reject: () => { }
      });

      const normalizedResult = normalizeAIResponse(result);

      if (!normalizedResult?.predictions) {
        logger.error("[EphemeralPrediction] AI response missing predictions", result);
        throw new Error("Invalid result from AI");
      }

      // 2. Persist Media (AS REQUESTED: No more unlinking, every file becomes a Media)
      let directory_id: Types.ObjectId | undefined;
      if (userId) {
        const userDirectory = await DirectoryModel.findOne({ creator_id: userId, parent_id: null });
        if (userDirectory) {
          const myDocsDir = await DirectoryService.ensureDirectory("My Documents", userDirectory._id.toString(), new Types.ObjectId(userId));
          directory_id = myDocsDir._id;
        }
      }

      const uploadedOriginalPath = await saveFileToLocal(
        file.path, 
        `${filenameWithoutExt}_${Date.now()}`, 
        'public/uploads/images', 
        'image', 
        userId ? 'private' : 'public'
      ).then(res => res.secure_url);

      if (isPdfUpload(file.originalname) || isPdfUpload(file.path)) {
        logger.info(
          `[PDF_FILE] makeEphemeralPrediction:uploaded originalName=${file.originalname} tempPath=${file.path} mediaPath=${uploadedOriginalPath}`
        );
      }

      const newMedia = new MediaModel({
        name: file.originalname,
        mediaPath: uploadedOriginalPath,
        creator_id: userId,
        directory_id,
        type: 'image',
      });
      await newMedia.save();

      if (isPdfUpload(file.originalname) || isPdfUpload(file.path)) {
        logger.info(
          `[PDF_FILE] makeEphemeralPrediction:media_created mediaId=${newMedia._id.toString()} mediaPath=${newMedia.mediaPath}`
        );
      }

      // NEW: Create Prediction History Record (Ensures chat compatibility and history tracking)
      const historyRecord = await PredictionHistoryModel.create({
        user: userId,
        media: newMedia._id,
        mediaPath: uploadedOriginalPath,
        modelUsed: options?.engine || 'hybrid',
        source: 'image_upload',
        document_type: normalizedResult.predictions[0]?.document_type || 'other',
        extracted_data: normalizedResult.predictions[0]?.extracted_data || normalizedResult.predictions[0] || {},
        processingTime: 0, 
        isCorrect: null,
        vectorPointIds: normalizedResult.vector_point_ids || []
      });

      return {
        predictions: normalizedResult.predictions,
        processed_media_base64: normalizedResult.processed_media_base64,
        mediaId: newMedia._id,
        predictionId: historyRecord._id,
        mediaPath: uploadedOriginalPath
      };

    } catch (err) {
      logger.error(`[EphemeralPrediction] Failed: ${file.originalname}`, err);
      throw err;
    } finally {
      // We still clean up the Multer temp file as we've already COPIED it to public/uploads/images
      if (file.path && fs.existsSync(file.path)) {
        await fs.promises.unlink(file.path).catch(() => { });
      }
    }
  },

  makeBatchPredictions: async (
    userId: Types.ObjectId | undefined,
    files: Express.Multer.File[],
    req: Request,
    options?: any
  ): Promise<PredictionHistoryDoc[]> => {
    if (!files.length) throw new BadRequestError("Không có file.");
    const startTime = Date.now();

    let directory_id: Types.ObjectId | undefined;
    if (userId) {
      const userDirectory = await DirectoryModel.findOne({ creator_id: userId, parent_id: null });
      if (userDirectory) {
        const myDocsDir = await DirectoryService.ensureDirectory("My Documents", userDirectory._id.toString(), new Types.ObjectId(userId));
        directory_id = myDocsDir._id;
      }
    }
    const activeModel = await AIModelService.findActiveModelForTask("DOCUMENT_EXTRACTION");
    const modelName = activeModel ? activeModel.name : 'unknown_model';

    const promises = files.slice(0, 2).map(async (file) => {
      try {
        const optimizedBuffer = await optimizeImage(file.path);
        const tempId = new Types.ObjectId().toString();
        const filenameWithoutExt = path.parse(file.originalname).name;

        const [result, uploadedOriginalPath] = await Promise.all([
          batchProcessor.add({
            id: tempId,
            userId: userId,
            buffer: optimizedBuffer,
            originalName: file.originalname,
            mediaType: 'image',
            options: options,
            resolve: () => { },
            reject: () => { }
          }),
          saveFileToLocal(file.path, `${filenameWithoutExt}_${Date.now()}`, 'public/uploads/images', 'image', 'private')
            .then(res => res.secure_url)
            .catch(() => `${file.filename}${path.extname(file.originalname)}`)
        ]);

        const normalizedResult = normalizeAIResponse(result);

        if (!normalizedResult?.predictions || !normalizedResult?.processed_media_base64) {
          logger.error("[BatchPrediction] AI response missing data even after normalization", result);
          throw new Error("Invalid result from AI");
        }

        const newMedia = new MediaModel({
          name: file.originalname,
          mediaPath: uploadedOriginalPath,
          creator_id: userId,
          directory_id,
          type: 'image',
        });
        await newMedia.save();

        if (isPdfUpload(file.originalname) || isPdfUpload(file.path)) {
          logger.info(
            `[PDF_FILE] makeBatchPrediction:media_created mediaId=${newMedia._id.toString()} originalName=${file.originalname} mediaPath=${uploadedOriginalPath}`
          );
        }

        const processedMediaPathForDb = await saveBase64ToLocal(
          normalizedResult.processed_media_base64,
          'public/processed/images',
          'image',
          'private'
        );

        const newPrediction = await PredictionHistoryModel.create({
          user: userId,
          media: newMedia._id,
          mediaPath: newMedia.mediaPath,
          extracted_data: result.predictions,
          processedMediaPath: processedMediaPathForDb,
          modelUsed: modelName,
          source: PREDICTION_SOURCES.IMAGE_UPLOAD,
          vectorPointIds: normalizedResult.vector_point_ids || []
        });

        return newPrediction.populate<{ media: MediaDoc, user: UserDoc }>([
          { path: "user", select: "-password" },
          { path: "media" }
        ]);

      } catch (err) {
        logger.error(`[BatchError] Failed: ${file.originalname}`, err);
        return null;
      } finally {
        if (file.path && fs.existsSync(file.path)) {
          await fs.promises.unlink(file.path).catch(() => { });
        }
      }
    });

    const results = await Promise.all(promises);
    const predictions = results.filter((p) => p !== null) as any[];

    analyticsService.trackEvent({
      eventName: userId ? AnalyticsEventName.SUCCESSFUL_PREDICTION : AnalyticsEventName.SUCCESSFUL_TRIAL,
      req,
      eventData: { fileCount: files.length }
    });

    return predictions;
  },

  makePrediction: async (
    userId: Types.ObjectId | undefined,
    file: Express.Multer.File,
    type: "image",
    req: Request
  ): Promise<{ predictionId: string, status: string }> => {
    if (!file) throw new BadRequestError("No file.");
    const predictionId = new Types.ObjectId();

    let directory_id: Types.ObjectId | undefined;
    if (userId) {
      const userDirectory = await DirectoryModel.findOne({ creator_id: userId, parent_id: null });
      if (userDirectory) directory_id = userDirectory._id;
    }
    const activeModel = await AIModelService.findActiveModelForTask("DOCUMENT_EXTRACTION");
    const modelName = activeModel ? activeModel.name : 'unknown_model';

    const newMedia = new MediaModel({
      name: file.originalname,
      mediaPath: "processing",
      creator_id: userId,
      directory_id,
      type: 'image',
    });
    await newMedia.save();

    if (isPdfUpload(file.originalname) || isPdfUpload(file.path)) {
      logger.info(
        `[PDF_FILE] makePrediction:media_processing_created mediaId=${newMedia._id.toString()} predictionId=${predictionId.toString()} originalName=${file.originalname} tempPath=${file.path}`
      );
    }

    await PredictionHistoryModel.create({
      _id: predictionId,
      user: userId,
      media: newMedia._id,
      mediaPath: "processing",
      extracted_data: [],
      processedMediaPath: "processing",
      modelUsed: modelName,
      source: 'image_upload',
      processingTime: 0
    });

    await predictionQueue.add('prediction-job', {
      predictionId: predictionId.toString(),
      mediaId: newMedia._id.toString(),
      userId: userId?.toString(),
      directoryId: directory_id?.toString(),
      filePath: file.path,
      fileOriginalName: file.originalname,
      fileType: 'image',
      modelName,
      startTime: Date.now(),
      analyticsData: { ip: req.ip, userAgent: req.headers['user-agent'] },
      lang: req.headers["accept-language"]?.split(",")[0].toLowerCase() === "vi" ? "vi" : "en"
    }, { removeOnComplete: true });

    if (isPdfUpload(file.originalname) || isPdfUpload(file.path)) {
      logger.info(
        `[PDF_FILE] makePrediction:queued mediaId=${newMedia._id.toString()} predictionId=${predictionId.toString()}`
      );
    }

    return { predictionId: predictionId.toString(), status: 'processing' };
  },

  makeUrlPrediction: async (
    userId: Types.ObjectId | undefined,
    url: string,
    req: Request
  ): Promise<PredictionHistoryDoc> => {
    const startTime = Date.now();
    let finalUrl = url;

    try {
      if (url.startsWith('data:image')) {
        const base64Data = url.split(',')[1];
        finalUrl = await saveBase64ToLocal(base64Data, 'public/uploads/images', 'image', 'private');
      }
    } catch (e) { }

    let directory_id: Types.ObjectId | undefined;
    if (userId) {
      const userDirectory = await DirectoryModel.findOne({ creator_id: userId, parent_id: null });
      if (userDirectory) directory_id = userDirectory._id;
    }

    const activeModel = await AIModelService.findActiveModelForTask("DOCUMENT_EXTRACTION");
    const modelName = activeModel ? activeModel.name : 'unknown_model';

    try {
      const aiResponse = await axios.post(`${AI_SERVICE_URL}/predict/url`, { url: finalUrl }, {
        headers: { "Content-Type": "application/json" }
      });
      const predictionResult = aiResponse.data;

      if (!predictionResult || !predictionResult.predictions) throw new BadRequestError("URL không hợp lệ.");

      const processedMediaPathForDb = await saveBase64ToLocal(
        predictionResult.processed_media_base64,
        'public/processed/images',
        'image',
        'private'
      );

      const newMedia = new MediaModel({
        name: `URL Prediction - ${new Date().toISOString()}`,
        mediaPath: finalUrl,
        creator_id: userId,
        directory_id,
        type: 'image',
        isExternalUrl: true,
      });
      await newMedia.save();

      const processingTime = Date.now() - startTime;
      const newPrediction = await PredictionHistoryModel.create({
        user: userId,
        media: newMedia._id,
        mediaPath: processedMediaPathForDb,
        extracted_data: predictionResult.predictions,
        processedMediaPath: processedMediaPathForDb,
        modelUsed: modelName,
        source: PREDICTION_SOURCES.URL_INPUT,
        processingTime,
        vectorPointIds: predictionResult.vector_point_ids || []
      });

      analyticsService.trackEvent({
        eventName: userId ? AnalyticsEventName.SUCCESSFUL_PREDICTION : AnalyticsEventName.SUCCESSFUL_TRIAL,
        req,
        eventData: { type: 'url', url: finalUrl },
        processingTime
      });

      return newPrediction.populate<{ media: MediaDoc, user: UserDoc }>([{ path: "user", select: "-password" }, { path: "media" }]);
    } catch (error: any) {
      logger.error(`[UrlPrediction] Failed: ${finalUrl}`, error);
      throw error;
    }
  },
};
