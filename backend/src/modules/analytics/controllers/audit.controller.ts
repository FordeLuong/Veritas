import { Request, Response, NextFunction } from "express";
import { auditService } from "../services/audit.service";
import { logger } from "@shared/utils/logger.util";

export const auditController = {
  createAuditLog: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { action, doc_name, details, status, timestamp } = req.body;
      
      const logData = {
        action,
        docName: doc_name,
        details,
        status,
        timestamp: timestamp ? new Date(timestamp) : new Date(),
      };

      const newLog = await auditService.createLog(logData);
      
      res.status(201).json({
        status: "success",
        message: "Audit log created successfully.",
        logId: newLog._id,
      });
    } catch (error) {
      logger.error("[AuditController] Error creating audit log:", error);
      next(error);
    }
  },

  getAuditLogs: async (req: Request, res: Response, next: NextFunction) => {
    try {
      const limit = parseInt(req.query.limit as string) || 50;
      const skip = parseInt(req.query.skip as string) || 0;
      
      const logs = await auditService.getLogs(limit, skip);
      const stats = await auditService.getStats();

      res.status(200).json({
        status: "success",
        data: logs,
        stats,
      });
    } catch (error) {
      next(error);
    }
  }
};
