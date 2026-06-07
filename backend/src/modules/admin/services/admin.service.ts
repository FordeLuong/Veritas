import { UserModel, UserDoc } from "@modules/user/models/user.model";
import {
  PredictionHistoryModel,
  PredictionHistoryDoc,
} from "@modules/prediction/models/prediction_history.model";
import { FeedbackModel } from "@modules/feedback/models/feedback.model";
import { MediaModel, MediaDoc } from "@modules/medias/models/medias.model";
import { DirectoryModel } from "@modules/medias/models/directory.model";
import { AnalyticsEventModel } from "@modules/analytics/models/analytics_event.model";
import { userService } from "@modules/user/services/user.service";

import { NotFoundError } from "@shared/errors";
import { BrowseResult, DirectoryItem } from "@shared/types/zod/admin.zod";
import path from "path";
import { AnalyticsEventName } from "@shared/constants/analytics.constants";
import { AppError } from "@shared/errors";

import fs from 'fs/promises';
import { logger } from "@shared/utils/logger.util";
export class AdminService {
  /**
   * Tổng hợp dữ liệu cho trang Dashboard của Admin.
   */
  public async getDashboardData() {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const [stats] = await Promise.all([
      PredictionHistoryModel.aggregate([
        {
          $facet: {
            totalPredictions: [{ $count: "count" }],
            todayPredictions: [
              { $match: { createdAt: { $gte: today } } },
              { $count: "count" },
            ],
            weeklyActivity: [
              { $match: { createdAt: { $gte: sevenDaysAgo } } },
              {
                $group: {
                  _id: {
                    $dateToString: { format: "%Y-%m-%d", date: "$createdAt" },
                  },
                  predictions: { $sum: 1 },
                },
              },
              { $sort: { _id: 1 } },
            ],
            topBreeds: [
              { $unwind: "$predictions" },
              { $group: { _id: "$predictions.class", count: { $sum: 1 } } },
              { $sort: { count: -1 } },
              { $limit: 5 },
              { $project: { breed: "$_id", count: 1, _id: 0 } },
            ],
          },
        },
      ]),
    ]);

    const [totalUsers, totalFeedback, correctFeedbackCount, visitsAggregation] =
      await Promise.all([
        UserModel.countDocuments({ isDeleted: false }),
        FeedbackModel.countDocuments({ isDeleted: false }),
        FeedbackModel.countDocuments({
          status: "approved_for_training",
          isDeleted: false,
        }),
        AnalyticsEventModel.aggregate([
          {
            $match: {
              eventName: AnalyticsEventName.PAGE_VISIT,
              date: { $gte: today },
            },
          },
          { $group: { _id: null, total: { $sum: "$count" } } },
        ]),
      ]);

    const totalPredictions = stats[0]?.totalPredictions[0]?.count || 0;
    const todayPredictions = stats[0]?.todayPredictions[0]?.count || 0;
    const weeklyActivity = stats[0]?.weeklyActivity || [];
    const topBreeds = stats[0]?.topBreeds || [];
    const todayVisits = visitsAggregation[0]?.total || 0;
    const accuracy =
      totalFeedback > 0 ? (correctFeedbackCount / totalFeedback) * 100 : 0;

    const activityMap = new Map(
      weeklyActivity.map((item: { _id: string; predictions: number }) => [
        item._id,
        item.predictions,
      ])
    );
    const fullWeeklyActivity = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dayString = d.toISOString().split("T")[0];
      fullWeeklyActivity.push({
        day: dayString,
        predictions: activityMap.get(dayString) || 0,
        visits: 0,
      });
    }

    return {
      stats: {
        totalUsers,
        totalPredictions,
        totalFeedback,
        accuracy: parseFloat(accuracy.toFixed(2)),
        todayVisits: todayVisits,
        todayPredictions,
      },
      charts: {
        weeklyActivity: fullWeeklyActivity,
        topBreeds,
        accuracyTrend: [],
      },
    };
  }

  /**
   * Duyệt hệ thống file ảo để quản lý media.
   */
  async browseDirectory(path: string, query: any): Promise<BrowseResult> {
    const parts = path.split("/").filter(Boolean);
    const { startDate, endDate } = query;

    const dateQuery: any = {};
    if (startDate || endDate) {
      if (startDate) dateQuery.$gte = new Date(startDate);
      if (endDate) dateQuery.$lte = new Date(endDate);
    }

    if (parts.length === 0) {
      const users = await UserModel.find({ isDeleted: false })
        .select("username")
        .lean();
      const directories: DirectoryItem[] = users.map((user: any) => ({
        id: user.username,
        name: user.username,
        type: "folder",
      }));
      directories.push({
        id: "guest_predictions",
        name: "Guest Predictions",
        type: "folder",
      });
      directories.push({
        id: "incorrect_predictions",
        name: "incorrect_predictions",
        type: "folder",
      });
      return { directories, histories: [] };
    }

    if (parts[0] === "guest_predictions") {
      if (parts.length === 1) {
        return {
          directories: [
            { id: "images", name: "images", type: "folder" },
            { id: "videos", name: "videos", type: "folder" },
          ],
          histories: [],
        };
      }
      if (
        parts.length === 2 &&
        (parts[1] === "images" || parts[1] === "videos")
      ) {
        const mediaType = parts[1] === "images" ? "image" : "video";
        const mediaIds = await MediaModel.find({
          creator_id: null,
          type: { $regex: `^${mediaType}/`, $options: "i" },
        }).select("_id");
        const mediaObjectIds = mediaIds.map((m: any) => m._id);
        const historyQuery: any = {
          user: null,
          media: { $in: mediaObjectIds },
        };
        if (Object.keys(dateQuery).length > 0)
          historyQuery.createdAt = dateQuery;
        const histories = await PredictionHistoryModel.find(historyQuery)
          .populate("media")
          .populate("feedback");
        return { directories: [], histories };
      }
    }

    if (parts[0] === "incorrect_predictions" && parts.length === 1) {
      const { breed } = query;
      let feedbackQuery: any = { isCorrect: false };
      if (breed && breed !== "all") {
        feedbackQuery.user_submitted_label = {
          $regex: `^${breed}$`,
          $options: "i",
        };
      }
      const incorrectFeedbacks = await FeedbackModel.find(
        feedbackQuery
      ).populate({
        path: "prediction_id",
        populate: [{ path: "media" }, { path: "feedback" }],
      });
      const histories = incorrectFeedbacks
        .map((fb: any) => fb.prediction_id)
        .filter(Boolean) as unknown as PredictionHistoryDoc[];
      return { directories: [], histories };
    }

    if (parts.length === 1) {
      const username = parts[0];
      const user = await UserModel.findOne({
        username: username,
        isDeleted: false,
      });
      if (user) {
        return {
          directories: [
            { id: "images", name: "images", type: "folder" },
            { id: "videos", name: "videos", type: "folder" },
          ],
          histories: [],
        };
      }
    }

    if (parts.length === 2) {
      const username = parts[0];
      const user = await UserModel.findOne({
        username: username,
        isDeleted: false,
      });
      if (user && (parts[1] === "images" || parts[1] === "videos")) {
        const mediaType = parts[1] === "images" ? "image" : "video";
        const mediaIds = await MediaModel.find({
          creator_id: user._id,
          type: mediaType,
        }).select("_id");
        const mediaObjectIds = mediaIds.map((m) => m._id);
        const historyQuery: any = {
          user: user._id,
          media: { $in: mediaObjectIds },
        };
        if (Object.keys(dateQuery).length > 0)
          historyQuery.createdAt = dateQuery;
        const histories = await PredictionHistoryModel.find(historyQuery)
          .populate("media")
          .populate("feedback");
        return { directories: [], histories };
      }
    }

    throw new NotFoundError(`Path not found: ${path}`);
  }

  /**
   * Duyệt hệ thống file media ảo cho trang quản lý media.
   */
  async browseMediaByLogic(
    path: string
  ): Promise<{ directories: DirectoryItem[]; media: MediaDoc[] }> {
    const directoryId = path ? path : null;

    logger.info(
      `[CORE_SERVICE] Duyệt thư mục thật với parent_id/directory_id: ${directoryId === null ? '"null" (root)' : `"${directoryId}"`
      }`
    );

    const [subDirectories, mediaFiles] = await Promise.all([
      DirectoryModel.find({ parent_id: directoryId, isDeleted: false })
        .sort({ name: 1 })
        .lean(),
      MediaModel.find({ directory_id: directoryId, isDeleted: false }).sort({
        createdAt: -1,
      }),
    ]);

    logger.info(
      `[CORE_SERVICE] Kết quả từ CSDL: tìm thấy ${subDirectories.length} thư mục con, ${mediaFiles.length} media files.`
    );

    const directoryItems: DirectoryItem[] = subDirectories.map((dir: any) => ({
      id: dir._id.toString(),
      name: dir.name,
      type: "folder",
    }));

    return { directories: directoryItems, media: mediaFiles };
  }

  /**
   * [Admin] Xóa vĩnh viễn một media file và các bản ghi liên quan.
   */
  async deleteMedia(mediaId: string): Promise<{ message: string }> {
    const media = await MediaModel.findById(mediaId);
    if (!media) throw new NotFoundError("Không tìm thấy media.");

    try {
      const fullPath = path.join(process.cwd(), media.mediaPath.startsWith('/') ? media.mediaPath.substring(1) : media.mediaPath);
      logger.info(`[Admin Service] Deleting local resource for media ${mediaId}: ${fullPath}`);
      await fs.unlink(fullPath);
    } catch (error: any) {
      if (error.code !== "ENOENT")
        logger.error(`Không thể xóa file local: ${media.mediaPath}`, error.message);
    }

    const relatedHistories = await PredictionHistoryModel.find({
      media: media._id,
    });
    const historyIds = relatedHistories.map((h: any) => h._id);
    if (historyIds.length > 0) {
      await FeedbackModel.deleteMany({ prediction_id: { $in: historyIds } });
      await PredictionHistoryModel.deleteMany({ _id: { $in: historyIds } });
    }
    await media.deleteOne();
    return {
      message: `Đã xóa thành công media và ${historyIds.length} bản ghi lịch sử liên quan.`,
    };
  }

  /**
   * [Admin] Duyệt hệ thống file dataset local.
   */
  async browseDatasetDirectory(
    relativePath: string
  ): Promise<{ directories: DirectoryItem[]; files: any[] }> {
    try {
      const folderPath = relativePath.startsWith("/")
        ? relativePath.substring(1)
        : relativePath;

      const fullPath = path.join(process.cwd(), folderPath);
      let entries: any[] = [];
      try {
        entries = await fs.readdir(fullPath, { withFileTypes: true });
      } catch (err: any) {
        if (err.code !== "ENOENT") throw err;
      }

      const directories: DirectoryItem[] = [];
      const files: any[] = [];

      for (const entry of entries) {
        if (entry.isDirectory()) {
          directories.push({
            id: path.join(folderPath, entry.name).replace(/\\/g, '/'),
            name: entry.name,
            type: "folder",
          });
        } else {
          const stat = await fs.stat(path.join(fullPath, entry.name));
          files.push({
            id: path.join(folderPath, entry.name).replace(/\\/g, '/'),
            name: entry.name,
            type: "image", // simplified
            size: stat.size,
            createdAt: stat.birthtime.toISOString(),
            url: `/${folderPath}/${entry.name}`.replace(/\/\//g, '/'),
          });
        }
      }

      return { directories, files };
    } catch (error: any) {
      logger.error(
        `[Admin Service] Error browsing local path '${relativePath}':`,
        error
      );
      throw new AppError("Failed to browse local dataset.");
    }
  }

  async generateDatasetArchiveUrl(): Promise<string> {
    logger.info('[Admin Service] Generating archive URL placeholder...');
    return "/api/admin/dataset/download"; // Placeholder for API route that would Zip and return
  }

  public async getEnrichedUsers(
    options: { page?: number; limit?: number; search?: string } = {}
  ): Promise<{ pagination: any; users: any[] }> {
    const usersResult = await userService.getAll(options);

    const enrichedUsersPromises = (usersResult.data || []).map(async (user: any) => {
      if (!user) return null;

      const [predictionStats] = await Promise.all([
        PredictionHistoryModel.aggregate([
          { $match: { user: user._id } },
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              correct: {
                $sum: { $cond: [{ $eq: ["$isCorrect", true] }, 1, 0] },
              },
            },
          },
        ]),
      ]);

      const totalPredictions = predictionStats[0]?.total || 0;
      const correctPredictions = predictionStats[0]?.correct || 0;

      return {
        id: user.id,
        name: user.username,
        email: user.email,
        role: user.role,
        createdAt: user.createdAt.toISOString(),
        stats: {
          predictions: totalPredictions,
          collected: 0,
          accuracy:
            totalPredictions > 0
              ? (correctPredictions / totalPredictions) * 100
              : 0,
        },
        status: user.verify ? "active" : "pending_verification",
      };
    });

    const enrichedUsers = await Promise.all(enrichedUsersPromises);


    return {
      pagination: {
        total: usersResult.total,
        page: usersResult.page,
        limit: usersResult.limit,
        totalPages: usersResult.totalPages,
      },
      users: enrichedUsers, // This now contains the fully enriched user data
    };
  }

  /**
   * Lấy các cảnh báo hệ thống, ví dụ như các giống chó mới tiềm năng.
   */
  public async getSystemAlerts() {
    const NEW_BREED_THRESHOLD = 3;
    const potentialNewBreeds = await FeedbackModel.aggregate([
      {
        $match: {
          status: "pending",
          user_submitted_label: { $nin: [null, ""] },
        },
      },
      {
        $group: {
          _id: "$user_submitted_label",
          count: { $sum: 1 },
          lastReported: { $max: "$createdAt" },
        },
      },
      { $match: { count: { $gte: NEW_BREED_THRESHOLD } } },
      { $sort: { count: -1 } },
    ]);
    return potentialNewBreeds.map((item: any) => ({
      id: item._id,
      type: "new_breed_suggestion",
      message: `Giống chó '${item._id}' được đề xuất ${item.count} lần.`,
      lastReported: item.lastReported,
    }));
  }

  /**
   * Lấy dữ liệu thống kê sử dụng cho trang Usage Tracking.
   */
  public async getUsageStats() {
    const sevenDaysAgo = new Date(new Date().setDate(new Date().getDate() - 7));

    const baseQueries: Promise<any>[] = [
      UserModel.find({ isDeleted: false })
        .select("username email plan remainingTokens createdAt")
        .lean(),
    ];

    baseQueries.push(
      AnalyticsEventModel.find({
        eventName: {
          $in: [
            AnalyticsEventName.SUCCESSFUL_PREDICTION
          ],
        },
        date: { $gte: sevenDaysAgo },
      }).lean()
    );

    const results = await Promise.all(baseQueries);
    const users = results[0];
    const analyticsEvents = results[1] || [];

    const usageData = users.map((user: any) => {
      return {
        userId: user._id.toString(),
        userName: user.username,
        email: user.email,
        tokensUsed: 0,
        tokensLimit: 0,
        plan: "Pure Auth",
        lastActive: user.createdAt?.toISOString() || "",
      };
    });

    const tokensByDay = new Map<string, number>();
    for (let i = 0; i < 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      tokensByDay.set(d.toISOString().split("T")[0], 0);
    }
    analyticsEvents.forEach((event: any) => {
      const day = event.date.toISOString().split("T")[0];
      if (tokensByDay.has(day)) {
        tokensByDay.set(day, (tokensByDay.get(day) || 0) + event.count);
      }
    });
    const tokensChartData = Array.from(tokensByDay.entries())
      .map(([date, tokens]) => ({ date, tokens }))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const plansChartData = [{ name: "Pure Auth", count: users.length }];

    let storageStats = null;

    return {
      usageData,
      tokensChartData,
      plansChartData,
      storageStats,
    };
  }
}
