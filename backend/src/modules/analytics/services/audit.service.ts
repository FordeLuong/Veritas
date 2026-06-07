import { AuditLogModel, AuditLogDoc } from "../models/audit_log.model";

export class AuditService {
  async createLog(data: Partial<AuditLogDoc>): Promise<AuditLogDoc> {
    const log = new AuditLogModel(data);
    return await log.save();
  }

  async getLogs(limit: number = 50, skip: number = 0): Promise<AuditLogDoc[]> {
    return await AuditLogModel.find()
      .sort({ timestamp: -1 })
      .limit(limit)
      .skip(skip);
  }

  async getStats(): Promise<any> {
    const total = await AuditLogModel.countDocuments();
    const actions = await AuditLogModel.aggregate([
      { $group: { _id: "$action", count: { $sum: 1 } } },
      { $sort: { count: -1 } }
    ]);
    return { total, actions };
  }
}

export const auditService = new AuditService();
