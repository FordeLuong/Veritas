import { UserModel } from "@modules/user/models/user.model";
import { PredictionHistoryModel } from "@modules/prediction/models/prediction_history.model";
import { FeedbackModel } from "@modules/feedback/models/feedback.model";

import * as ExcelJS from 'exceljs';
import {
  Document, Packer, Paragraph, TextRun, HeadingLevel,
  Table, TableRow, TableCell, WidthType, BorderStyle, AlignmentType
} from 'docx';
import { logger } from "@shared/utils/logger.util";

export interface ReportDateRange {
  startDate: Date;
  endDate: Date;
}

const formatBytes = (bytes: number, decimals = 2) => {
  if (!bytes || bytes === 0) return '0 Bytes';
  const k = 1024;
  const dm = decimals < 0 ? 0 : decimals;
  const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB', 'PB', 'EB', 'ZB', 'YB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
};

export class ReportService {
  public async getReportData(range: ReportDateRange) {
    const { startDate, endDate } = range;

    const [
      totalUsers,
      newUsers,
      activeUsers,
      totalPredictions,
      revenueStats,
      feedbackStats,
      dailyActivity,
      topBreeds,
    ] = await Promise.all([
      UserModel.countDocuments({ isDeleted: false, createdAt: { $lte: endDate } }),
      UserModel.countDocuments({ isDeleted: false, createdAt: { $gte: startDate, $lte: endDate } }),
      PredictionHistoryModel.distinct('user', { createdAt: { $gte: startDate, $lte: endDate } }),
      PredictionHistoryModel.countDocuments({ createdAt: { $gte: startDate, $lte: endDate } }),
      FeedbackModel.aggregate([
        { $match: { createdAt: { $gte: startDate, $lte: endDate } } },
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            approved: { $sum: { $cond: [{ $eq: ["$status", "approved_for_training"] }, 1, 0] } }
          }
        }
      ]),
      PredictionHistoryModel.aggregate([
        { $match: { createdAt: { $gte: startDate, $lte: endDate } } },
        { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt" } }, count: { $sum: 1 } } },
        { $sort: { _id: 1 } }
      ]),
      PredictionHistoryModel.aggregate([
        { $match: { createdAt: { $gte: startDate, $lte: endDate } } },
        { $unwind: '$predictions' },
        { $group: { _id: '$predictions.class', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
        { $project: { breed: '$_id', count: 1, _id: 0 } },
      ]),

      UserModel.aggregate([
        { $match: { isDeleted: false } },
        { $group: { _id: '$plan', count: { $sum: 1 } } },
        { $lookup: { from: 'plans', localField: '_id', foreignField: 'slug', as: 'planDetails' } },
        { $project: { planName: { $ifNull: [{ $arrayElemAt: ['$planDetails.name', 0] }, '$_id'] }, count: 1, _id: 0 } }
      ])
    ]);

    const activeUserCount = activeUsers.length;
    const totalRevenue = 0;
    const arpu = 0;
    const totalFeedbacks = feedbackStats[0]?.total || 0;
    const approvedFeedbacks = feedbackStats[0]?.approved || 0;
    const accuracy = totalFeedbacks > 0 ? (approvedFeedbacks / totalFeedbacks) * 100 : 0;

    return {
      meta: { startDate, endDate, generatedAt: new Date() },
      overview: { totalUsers, newUsers, activeUsers: activeUserCount, totalPredictions, totalRevenue, arpu, accuracy: parseFloat(accuracy.toFixed(2)) },
      charts: { dailyActivity, topBreeds, usersByPlan: [] },
    };
  }

  /**
   * Tạo báo cáo Excel.
   */
  public async generateExcelReport(range: ReportDateRange): Promise<ExcelJS.Buffer> {
    const data = await this.getReportData(range);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'DogDex Admin';

    const dashboardSheet = workbook.addWorksheet('Dashboard Summary');
    const headerStyle = { font: { bold: true, size: 12, color: { argb: 'FFFFFFFF' } }, fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2F75B5' } } } as any;

    dashboardSheet.columns = [
      { header: 'Hạng mục', key: 'metric', width: 40 },
      { header: 'Giá trị', key: 'value', width: 25 },
      { header: 'Ghi chú', key: 'note', width: 40 },
    ];
    dashboardSheet.getRow(1).eachCell((cell) => { cell.font = headerStyle.font; cell.fill = headerStyle.fill; });

    const addSectionHeader = (title: string) => {
      const row = dashboardSheet.addRow({ metric: title });
      row.font = { bold: true };
      row.getCell(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
    };

    addSectionHeader('I. Tài chính & Tăng trưởng');
    dashboardSheet.addRow({ metric: '  Doanh thu tổng (Revenue)', value: data.overview.totalRevenue.toLocaleString('vi-VN') + ' VND' });
    dashboardSheet.addRow({ metric: '  ARPU (Trung bình/User)', value: data.overview.arpu.toLocaleString('vi-VN') + ' VND' });
    dashboardSheet.addRow({ metric: '  Người dùng mới', value: data.overview.newUsers });
    dashboardSheet.addRow({ metric: '  Tổng người dùng', value: data.overview.totalUsers });

    addSectionHeader('II. Hiệu suất & Tương tác');
    dashboardSheet.addRow({ metric: '  Tổng lượt dự đoán', value: data.overview.totalPredictions });
    dashboardSheet.addRow({ metric: '  Người dùng hoạt động (Active)', value: data.overview.activeUsers });
    dashboardSheet.addRow({ metric: '  Độ chính xác AI (Feedback)', value: `${data.overview.accuracy}%` });



    const chartDataSheet = workbook.addWorksheet('Data for Charts');
    chartDataSheet.getCell('A1').value = 'Top Breeds';
    chartDataSheet.getRow(2).values = ['Giống chó', 'Số lần'];
    data.charts.topBreeds.forEach((b: any) => chartDataSheet.addRow([b.breed, b.count]));

    return workbook.xlsx.writeBuffer();
  }

  /**
   * Tạo báo cáo Word.
   */
  public async generateWordReport(range: ReportDateRange): Promise<Buffer> {
    const data = await this.getReportData(range);

    const createCell = (text: string, bold = false) => new TableCell({
      children: [new Paragraph({ children: [new TextRun({ text, bold })] })],
      verticalAlign: AlignmentType.CENTER,
    });

    const children = [
      new Paragraph({ text: 'BÁO CÁO HIỆU SUẤT HỆ THỐNG', heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
      new Paragraph({ text: `Kỳ báo cáo: ${range.startDate.toLocaleDateString('vi-VN')} - ${range.endDate.toLocaleDateString('vi-VN')}`, alignment: AlignmentType.CENTER, spacing: { after: 400 } }),

      new Paragraph({ text: '1. Tổng quan Tài chính', heading: HeadingLevel.HEADING_1 }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({ children: [createCell("Doanh thu", true), createCell("ARPU", true), createCell("New Users", true)] }),
          new TableRow({ children: [createCell(`${data.overview.totalRevenue.toLocaleString('vi-VN')} đ`), createCell(`${data.overview.arpu.toLocaleString('vi-VN')} đ`), createCell(`${data.overview.newUsers}`)] })
        ]
      }),
      new Paragraph({ text: '\n' }),

      new Paragraph({ text: '2. Top giống chó phổ biến', heading: HeadingLevel.HEADING_1 }),
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({ children: [createCell("Hạng", true), createCell("Giống chó", true), createCell("Lượt xem", true)] }),
          ...data.charts.topBreeds.slice(0, 5).map((b: any, i: number) => new TableRow({
            children: [createCell(`#${i + 1}`), createCell(b.breed), createCell(String(b.count))]
          }))
        ]
      }),
      new Paragraph({ text: '\n' }),
    ];



    children.push(new Paragraph({ text: `\nXuất lúc: ${new Date().toLocaleString('vi-VN')}`, alignment: AlignmentType.RIGHT, style: "IntenseQuote" }));

    const doc = new Document({ sections: [{ children }] });
    return Packer.toBuffer(doc);
  }
}