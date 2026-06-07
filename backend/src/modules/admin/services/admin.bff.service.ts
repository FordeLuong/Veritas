import { AdminService } from './admin.service';
import { feedbackService } from '@modules/feedback/services/feedback.service';
import { userService } from '@modules/user/services/user.service';
import { AppError, NotFoundError } from "@shared/errors";
import { predictionHistoryService } from '@modules/prediction/services/prediction_history.service';
import { ConfigService } from '@shared/services/config.service';
import { AIModelService } from '@modules/ai_models/services/ai_models.service';
import { UserRole } from '@modules/user/models/user.model';
import { CreateAIModelSchema } from '@shared/types/zod/ai_model.zod';

import { Types } from 'mongoose';
import { DirectoryItem } from '@shared/types/zod/admin.zod';
import { ReportDateRange, ReportService } from '@modules/analytics/services/report.service';
import * as ExcelJS from 'exceljs';
import { MediaDoc } from '@modules/medias/models/medias.model';
import { logger } from '@shared/utils/logger.util';
/**
 * Lớp này chứa toàn bộ logic nghiệp vụ cho trang Admin.
 * Nó tổng hợp logic từ các service lõi (AdminService, FeedbackService, UserService, v.v.)
 * và trả về dữ liệu thô để controller làm giàu (ví dụ: transform media URL).
 */
export class AdminBffService {
  private adminService: AdminService;
  private configService: ConfigService;
  private reportService: ReportService;

  constructor() {
    this.adminService = new AdminService();
    this.configService = new ConfigService();
    this.reportService = new ReportService();
  }

  // --- Dashboard ---
  public async getDashboardData() {
    return this.adminService.getDashboardData();
  }

  // --- Feedback Management ---
  public async getAdminFeedback(filters: any, pagination: { page: number; limit: number; }) {
    return feedbackService.getAdminFeedbackPageData(filters, pagination);
  }

  public async approveFeedback(id: string, adminId: Types.ObjectId, payload: { correctedLabel?: string }) {
    const updatedFeedback = await feedbackService.approveFeedback(id, adminId, payload.correctedLabel);
    return { message: 'Feedback đã được duyệt thành công.', data: updatedFeedback };
  }

  public async rejectFeedback(id: string, adminId: Types.ObjectId, payload: { reason?: string }) {
    const updatedFeedback = await feedbackService.rejectFeedback(id, adminId, payload.reason);
    return { message: 'Feedback đã bị từ chối.', data: updatedFeedback };
  }

  // --- User Management ---
  public async getEnrichedUsers(options: { page?: number, limit?: number, search?: string } = {}): Promise<{ pagination: any; users: any[] }> {
    return this.adminService.getEnrichedUsers(options);
  }

  public async createUser(data: { username: string; email: string; password: string; role: string; verify: string; }) {
    const verifyStatus = data.verify === 'active';
    const newUser = await userService.createUserByAdmin({ ...data, role: data.role as UserRole, verify: verifyStatus });
    return {
      success: true,
      message: 'User created successfully',
      data: newUser,
    };
  }

  public async updateUser(userId: string, data: { username?: string; email?: string; role?: string; status?: string; }) {
    const updateData: any = { username: data.username, email: data.email, role: data.role };
    if (data.status !== undefined) {
      updateData.verify = data.status === 'active';
    }
    const updatedUser = await userService.updateUserById(userId, updateData);
    return {
      success: true,
      message: 'User updated successfully',
      data: updatedUser,
    };
  }

  // --- Media & History Browsing ---
  public async browseMedia(path: string): Promise<{ directories: DirectoryItem[], media: MediaDoc[] }> {
    // --- LOGGING: Bắt đầu xử lý ---
    logger.info(`\n[BFF_SERVICE] Bắt đầu browseMedia với path: "${path}"`);

    const parts = path.split('/').filter(Boolean);
    const lastPart = parts.length > 0 ? parts[parts.length - 1] : null;

    // --- LOGGING: Phân tích path ---
    logger.info(`[BFF_SERVICE] Phân tích path: parts=${JSON.stringify(parts)}, lastPart="${lastPart}"`);

    // TRƯỜNG HỢP 1: Đang yêu cầu nội dung của một thư mục ảo ('images' hoặc 'videos')
    if (lastPart === 'images' || lastPart === 'videos') {
      const mediaTypeToFilter = lastPart.slice(0, -1); // 'image' hoặc 'video'
      const realDirectoryId = parts.slice(0, -1).join('/');

      // --- LOGGING: Vào nhánh "Thư mục ảo" ---
      logger.info(`[BFF_SERVICE] -> Nhánh THƯ MỤC ẢO. Lọc theo type: "${mediaTypeToFilter}", ID thư mục thật: "${realDirectoryId}"`);

      const coreResult = await this.adminService.browseMediaByLogic(realDirectoryId);

      // --- LOGGING: Kết quả nhận được từ Core Service (TRƯỚC KHI LỌC) ---
      logger.info(`[BFF_SERVICE] Core Service trả về: ${coreResult.directories.length} thư mục con, ${coreResult.media.length} media files.`);
      // In ra vài media item để kiểm tra type
      if (coreResult.media.length > 0) {
        logger.info(`[BFF_SERVICE] Ví dụ media type: "${coreResult.media[0].type}"`);
      }

      const filteredMedia = coreResult.media.filter((m: MediaDoc) => m.type?.startsWith(mediaTypeToFilter));

      // --- LOGGING: Kết quả SAU KHI LỌC ---
      logger.info(`[BFF_SERVICE] Sau khi lọc, còn lại: ${filteredMedia.length} media files.`);

      const finalResult = {
        directories: [],
        media: filteredMedia,
      };
      logger.info(`[BFF_SERVICE] Hoàn tất. Trả về ${finalResult.media.length} media.`);
      return finalResult;
    }

    // TRƯỜNG HỢP 2: Đang yêu cầu nội dung của một thư mục thật (hoặc thư mục gốc)
    const realDirectoryId = path;

    // --- LOGGING: Vào nhánh "Thư mục thật" ---
    logger.info(`[BFF_SERVICE] -> Nhánh THƯ MỤC THẬT. ID: "${realDirectoryId}"`);

    const coreResult = await this.adminService.browseMediaByLogic(realDirectoryId);

    // --- LOGGING: Kết quả nhận được từ Core Service ---
    logger.info(`[BFF_SERVICE] Core Service trả về: ${coreResult.directories.length} thư mục con, ${coreResult.media.length} media files.`);

    const virtualDirectories: DirectoryItem[] = [];
    const hasImages = coreResult.media.some((m: MediaDoc) => m.type?.startsWith('image'));
    const hasVideos = coreResult.media.some((m: MediaDoc) => m.type?.startsWith('video'));

    // --- LOGGING: Kiểm tra sự tồn tại của media để tạo thư mục ảo ---
    logger.info(`[BFF_SERVICE] Kiểm tra media: có ảnh? ${hasImages}, có video? ${hasVideos}`);

    if (hasImages) {
      virtualDirectories.push({
        id: `${path ? path + '/' : ''}images`,
        name: 'images',
        type: 'folder',
      });
    }

    if (hasVideos) {
      virtualDirectories.push({
        id: `${path ? path + '/' : ''}videos`,
        name: 'videos',
        type: 'folder',
      });
    }

    const finalResult = {
      directories: [...coreResult.directories, ...virtualDirectories],
      media: [],
    };

    logger.info(`[BFF_SERVICE] Hoàn tất. Trả về ${finalResult.directories.length} thư mục (bao gồm cả thật và ảo).`);
    return finalResult;
  }
  public async deleteMedia(mediaId: string) {
    return this.adminService.deleteMedia(mediaId);
  }

  public async browseDatasets(path: string) {
    return this.adminService.browseDatasetDirectory(path);
  }

  public async downloadDataset() {
    logger.info('[BFF Service] Yêu cầu tải về dataset archive.');
    return this.adminService.generateDatasetArchiveUrl();
  }

  public async getAdminHistories(options: { page?: number; limit?: number; search?: string; }) {
    return predictionHistoryService.getAllHistory(options);
  }

  public async browseHistories(path: string, query: any) {
    return this.adminService.browseDirectory(path, query);
  }

  // --- System & AI Config ---
  public async getUsageStats() {
    return this.adminService.getUsageStats();
  }

  public async getModelConfig() {
    return this.configService.getFullConfigForAdmin();
  }

  public async updateModelConfig(modelId: string | undefined, otherConfigData: any) {
    const promises = [];
    if (modelId) {
      promises.push(AIModelService.activateModel(modelId));
    }
    if (Object.keys(otherConfigData).length > 0) {
      promises.push(this.configService.updateAiConfig(otherConfigData));
    }
    await Promise.all(promises);
    const reloadResult = await this.configService.reloadAiService();
    return {
      message: 'AI configuration updated and reload triggered successfully.',
      details: reloadResult.details,
    };
  }

  public async uploadModel(file: Express.Multer.File, body: any, userId: Types.ObjectId) {
    const data = CreateAIModelSchema.parse(body);
    const newModel = await AIModelService.uploadAndCreateModel(
      file,
      data,
      userId
    );
    return { message: "Model uploaded and created successfully.", data: newModel };
  }

  // --- Alerts ---
  public async getAlerts() {
    const alerts = await this.adminService.getSystemAlerts();
    return { alerts };
  }


  public async getAIModels() {
    const models = await AIModelService.findAll();
    return {
      message: "Lấy danh sách AI models thành công.",
      data: models,
    };
  }

  public async activateAIModel(modelId: string) {
    const activatedModel = await AIModelService.activateModel(modelId);
    if (!activatedModel) {
      throw new NotFoundError("Không tìm thấy model để kích hoạt.");
    }
    // Sau khi kích hoạt model, trigger AI service để tải lại cấu hình
    await this.configService.reloadAiService();
    return { message: "Model đã được kích hoạt và AI service đã được yêu cầu tải lại.", data: activatedModel };
  }
  public async getReportPreview(range: ReportDateRange) {
    // Gọi hàm getReportData (giờ đã là public) để lấy JSON
    return this.reportService.getReportData(range);
  }

  public async generateExcelReport(range: ReportDateRange): Promise<ExcelJS.Buffer> {
    return this.reportService.generateExcelReport(range);
  }

  public async generateWordReport(range: ReportDateRange): Promise<Buffer> {
    return this.reportService.generateWordReport(range);
  }
}
