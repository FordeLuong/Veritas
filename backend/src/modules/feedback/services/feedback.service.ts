import { PredictionHistoryModel } from "@modules/prediction/models/prediction_history.model";
import { FeedbackModel, FeedbackDoc } from "../models/feedback.model";
import { NotFoundError, BadRequestError, NotAuthorizedError } from "@shared/errors";
import { Types } from 'mongoose';
import { UserModel, UserDoc } from "@modules/user/models/user.model";
import { emailService } from "@shared/services/email.service";
import path from 'path';
import { MediaModel } from "@modules/medias/models/medias.model";

import { slugify } from "@shared/utils/slugify.util";
import { PREDICTION_SOURCES } from "@shared/constants/prediction.constants";
import { logger } from "@shared/utils/logger.util";
interface QueryFilters {
  status?: FeedbackDoc['status']
  username?: string
  submittedLabel?: string
  startDate?: string
  endDate?: string
}

export const feedbackService = {

  async submitFeedback(userId: Types.ObjectId, data: { prediction_id: string; isCorrect: boolean; user_submitted_label?: string; notes?: string; file_path?: string; }) {
    const { prediction_id, isCorrect, user_submitted_label, notes } = data;

    if (!userId) throw new NotAuthorizedError('Bạn phải đăng nhập để gửi phản hồi.');

    const prediction = await PredictionHistoryModel.findById(prediction_id);
    if (!prediction) throw new NotFoundError('Không tìm thấy lịch sử dự đoán.');

    if (prediction.user?.toString() !== userId.toString()) throw new BadRequestError('Bạn không có quyền đánh giá kết quả này.');

    const existingFeedback = await FeedbackModel.findOne({ prediction_id });
    if (existingFeedback) {
      throw new BadRequestError('Bạn đã gửi phản hồi cho kết quả này rồi.');
    }

    const file_path = data.file_path || prediction.mediaPath;
    if (!file_path) throw new BadRequestError('Không tìm thấy đường dẫn file cho phản hồi này.');

    let final_file_path = file_path;

    if (prediction.source === PREDICTION_SOURCES.IMAGE_UPLOAD) {
      const from_public_id = file_path.substring(0, file_path.lastIndexOf('.')) || file_path;
      const to_public_id = `dataset/pending/${path.basename(from_public_id)}`;
      try {
        logger.info(`[Feedback Service] Attempting to move local resource to '${to_public_id}'.`);

        const fileExtension = path.extname(file_path);
        const final_file_path_with_ext = `${to_public_id}${fileExtension}`;

        const oldFullPath = path.join(process.cwd(), file_path);
        const newFullPath = path.join(process.cwd(), final_file_path_with_ext);
        const fs = await import('fs/promises');
        await fs.mkdir(path.dirname(newFullPath), { recursive: true });
        await fs.rename(oldFullPath, newFullPath);

        final_file_path = to_public_id;
        logger.info(`[Feedback Service] Successfully moved local resource. New path: ${final_file_path}`);

        if (prediction.media) {
          await MediaModel.updateOne({ _id: prediction.media }, { $set: { mediaPath: final_file_path_with_ext } });
          logger.info(`[Feedback Service] Updated Media entry ${prediction.media} to new path: ${final_file_path_with_ext}`);
        }
        await PredictionHistoryModel.updateOne({ _id: prediction._id }, { $set: { mediaPath: final_file_path_with_ext } });
        logger.info(`[Feedback Service] Updated PredictionHistory entry ${prediction._id} to new path: ${final_file_path_with_ext}`);

      } catch (error) {
        logger.warn(`[Feedback Service] Could not move local resource to '${to_public_id}'. Error: ${(error as Error).message}`);
      }
    } else {
      logger.info(`[Feedback Service] File from source '${prediction.source}' will not be moved. Path remains: ${file_path}`);
    }

    const predictionAfterUpdate = await PredictionHistoryModel.findById(prediction._id);
    const final_path_for_feedback = predictionAfterUpdate?.mediaPath || file_path;

    const feedback = await FeedbackModel.create({
      prediction_id: new Types.ObjectId(prediction_id),
      user_id: userId,
      isCorrect: isCorrect,
      user_submitted_label: user_submitted_label,
      notes: notes,
      file_path: final_path_for_feedback,
      status: 'pending_review',
    });

    // Send thank you email immediately on feedback submission
    const user = await UserModel.findById(userId).select('email username firstName');
    if (user && user.email) {
      const breedLabel = user_submitted_label || (await PredictionHistoryModel.findById(prediction_id).select('document_type'))?.document_type || 'Unknown';
      emailService.sendFeedbackThankYouEmail({
        to: user.email,
        userName: user.firstName || user.username || 'bạn',
        breedLabel: breedLabel,
        language: 'vi',
      }).catch((err: any) => logger.error(`Không thể gửi email cảm ơn đến ${user.email}:`, err));
    }

    return feedback;
  },


  // ... (các hàm khác không thay đổi)
  async getFeedbacks(filters: QueryFilters, pagination: { page: number; limit: number; }) {
    const { status, username, submittedLabel, startDate, endDate } = filters;
    const { page, limit } = pagination;
    const skip = (page - 1) * limit;

    const query: any = { isDeleted: false };
    if (status) query.status = status;
    if (submittedLabel) query.user_submitted_label = { $regex: submittedLabel, $options: 'i' };

    // Lọc theo khoảng thời gian
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    // Lọc theo username
    if (username) {
      const users = await UserModel.find({ username: { $regex: username, $options: 'i' } }).select('_id');
      const userIds = users.map((u: UserDoc) => u._id);
      // Nếu không tìm thấy user nào, trả về mảng rỗng
      if (userIds.length === 0) return { data: [], total: 0, page, limit, totalPages: 0 };
      query.user_id = { $in: userIds };
    }

    const feedbacks = await FeedbackModel.find(query)
      .populate('user_id', 'username')
      .populate('prediction_id')
      .sort({ createdAt: -1 }).skip(skip).limit(limit);
    const total = await FeedbackModel.countDocuments(query);

    return { data: feedbacks, total, page, limit, totalPages: Math.ceil(total / limit) };
  },

  /**
   * [Admin] Lấy toàn bộ dữ liệu cho trang quản lý feedback, bao gồm danh sách, thống kê tổng quan và thống kê người dùng.
   */
  async getAdminFeedbackPageData(filters: QueryFilters, pagination: { page: number; limit: number; }) {

    const [
      feedbackResult,
      statsResult,
    ] = await Promise.all([
      // 1. Lấy danh sách feedback có phân trang
      this.getFeedbacks(filters, pagination),

      // 2. Gộp các truy vấn thống kê
      FeedbackModel.aggregate([
        {
          $facet: {
            // Thống kê tổng quan theo status
            overallStats: [
              { $match: { isDeleted: false } },
              { $group: { _id: "$status", count: { $sum: 1 } } }
            ],
            // Thống kê top người dùng gửi feedback
            userStats: [
              { $match: { isDeleted: false } },
              { $group: { _id: "$user_id", total: { $sum: 1 }, approved: { $sum: { $cond: [{ $eq: ["$status", "approved_for_training"] }, 1, 0] } }, rejected: { $sum: { $cond: [{ $eq: ["$status", "rejected"] }, 1, 0] } } } },
              { $sort: { total: -1 } },
              { $limit: 10 },
              { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'user' } },
              { $unwind: '$user' },
              { $project: { _id: 0, userId: '$_id', username: '$user.username', totalSubmissions: '$total', approvedCount: '$approved', rejectedCount: '$rejected' } }
            ]
          }
        }
      ])
    ]);

    // Định dạng lại overallStats
    const stats = {
      pending_review: 0,
      approved_for_training: 0,
      rejected: 0,
    };
    (statsResult[0]?.overallStats || []).forEach((stat: { _id: keyof typeof stats, count: number }) => {
      if (Object.prototype.hasOwnProperty.call(stats, stat._id)) {
        stats[stat._id] = stat.count;
      }
    });

    return { stats, userStats: statsResult[0]?.userStats || [], feedbacks: feedbackResult };
  },

  async getFeedbackById(id: string) {
    const feedback = await FeedbackModel.findById(id).populate({ path: 'prediction_id', populate: { path: 'media' } }).populate('user_id', 'username email');
    if (!feedback) throw new NotFoundError('Không tìm thấy feedback.');
    return feedback;
  },


  async updateFeedback(
    id: string,
    data: {
      status: FeedbackDoc['status'];
      admin_id?: Types.ObjectId;
      reason?: string;
    },
    correctedLabel?: string) {
    const feedback = await FeedbackModel.findById(id).populate('prediction_id', 'predictions');
    if (!feedback) throw new NotFoundError('Không tìm thấy feedback để cập nhật.');

    const oldStatus = feedback.status;
    feedback.status = data.status;
    if (data.admin_id) feedback.admin_id = data.admin_id;
    if (data.reason) feedback.reason = data.reason;

    if (oldStatus === 'pending_review' && (data.status === 'approved_for_training' || data.status === 'rejected')) {
      const from_public_id_with_ext = feedback.file_path;
      const from_public_id = from_public_id_with_ext.substring(0, from_public_id_with_ext.lastIndexOf('.')) || from_public_id_with_ext;

      if (from_public_id && from_public_id.startsWith('dataset/pending/')) {
        const fileExtension = path.extname(from_public_id_with_ext);
        const fileName = path.basename(from_public_id);
        let to_public_id: string;

        if (data.status === 'approved_for_training') {
          const prediction = feedback.prediction_id as any;
          const rawBreedName = correctedLabel && correctedLabel.trim() !== ''
            ? correctedLabel
            : feedback.isCorrect
              ? prediction?.document_type
              : feedback.user_submitted_label;
          const breedName = slugify(rawBreedName || '');
          if (!breedName) {
            logger.warn(`[Feedback Service] Could not determine breed name for feedback ${id}. Using 'unknown'. Raw name: ${rawBreedName}`);
            to_public_id = `dataset/approved/unknown/${fileName}`;
          } else {
            to_public_id = `dataset/approved/${breedName}/${fileName}`;
          }
        } else { // 'rejected'
          to_public_id = `dataset/rejected/${fileName}`;
        }

        try {
          logger.info(`[Feedback Service] Attempting to move local resource to '${to_public_id}'.`);

          const new_path_with_ext = `${to_public_id}${fileExtension}`;
          const oldFullPath = path.join(process.cwd(), from_public_id_with_ext);
          const newFullPath = path.join(process.cwd(), new_path_with_ext);
          const fs = await import('fs/promises');
          await fs.mkdir(path.dirname(newFullPath), { recursive: true });
          await fs.rename(oldFullPath, newFullPath);

          feedback.file_path = new_path_with_ext;
          logger.info(`[Feedback Service] Successfully moved local resource for feedback ${id}. New public_id: ${to_public_id}`);

          const predictionId = (feedback.prediction_id as any)?._id;
          if (predictionId) {
            await PredictionHistoryModel.updateOne({ _id: predictionId }, { $set: { mediaPath: new_path_with_ext } });
            await MediaModel.updateOne({ _id: (feedback.prediction_id as any).media }, { $set: { mediaPath: new_path_with_ext } });
            logger.info(`[Feedback Service] Updated paths for PredictionHistory ${predictionId} and its Media.`);
          }
        } catch (error) {
          logger.warn(`[Feedback Service] Could not move local resource to '${to_public_id}' during status update. Error: ${(error as Error).message}`);
        }
      } else {
        logger.info(`[Feedback Service] File for feedback ${id} is not in 'dataset/pending/' or has no path. Skipping move. Path: ${from_public_id}`);
      }
    }
    await feedback.save();
    return feedback;
  },

  async deleteFeedback(id: string, force: boolean = false) {
    const feedback = await FeedbackModel.findById(id);
    if (!feedback) throw new NotFoundError('Không tìm thấy feedback.');

    // Logic xóa cứng
    if (force) {
      // Xóa file local nếu tồn tại
      try {
        if (feedback.file_path && feedback.file_path.startsWith('dataset/')) {
          const fs = await import('fs/promises');
          const fullPath = path.join(process.cwd(), feedback.file_path);
          logger.info(`[Feedback Service] Deleting local resource: ${fullPath}`);
          await fs.unlink(fullPath).catch(e => {
            if (e.code !== 'ENOENT') {
              logger.error(`Không thể xóa file local ${feedback.file_path}:`, e.message);
            }
          });
        }
      } catch (error: any) {
        logger.error(`Lỗi khi cố gắng xóa file local:`, error.message);
      }
      await PredictionHistoryModel.updateOne({ _id: feedback.prediction_id }, { $set: { isCorrect: null } });
      await feedback.deleteOne();
      return { message: 'Feedback đã được xóa vĩnh viễn.' };
    }

    // Logic xóa mềm (mặc định)
    feedback.isDeleted = true;
    await feedback.save();
    return { message: 'Feedback đã được xóa mềm.' };
  },

  /**
   * [Admin] Duyệt một feedback.
   */
  async approveFeedback(id: string, adminId: Types.ObjectId, correctedLabel?: string): Promise<FeedbackDoc> {
    const feedback = await this.getFeedbackById(id);

    if (feedback.status !== 'pending_review') {
      throw new BadRequestError('Feedback này đã được xử lý.');
    }

    if (correctedLabel && correctedLabel.trim() !== '') {
      feedback.user_submitted_label = correctedLabel.trim();
      feedback.isCorrect = false;
    }

    const updatedFeedback = await this.updateFeedback(id, {
      status: "approved_for_training",
      admin_id: adminId,
    },
      correctedLabel);
    await updatedFeedback.populate("user_id", "username email");


    const predictionId = (updatedFeedback.prediction_id as any)._id;
    await PredictionHistoryModel.updateOne(
      { _id: predictionId },
      { $set: { isCorrect: updatedFeedback.isCorrect } }
    );

    // Thank you email is now sent on submit, not on approve

    return updatedFeedback;
  },

  /**
   * [Admin] Từ chối một feedback.
   */
  async rejectFeedback(id: string, adminId: Types.ObjectId, reason?: string): Promise<FeedbackDoc> {
    const feedback = await this.getFeedbackById(id);

    if (feedback.status !== 'pending_review') {
      throw new BadRequestError('Feedback này đã được xử lý.');
    }

    const updatedFeedback = await this.updateFeedback(id, {
      status: "rejected",
      admin_id: adminId,
      reason: reason,
    });
    await updatedFeedback.populate("user_id", "username email");


    const predictionId = (updatedFeedback.prediction_id as any)._id;
    await PredictionHistoryModel.updateOne(
      { _id: predictionId },
      { $set: { isCorrect: true } }
    );

    return updatedFeedback;
  },
};