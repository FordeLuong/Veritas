import { Router } from "express";
import { auditController } from "../controllers/audit.controller";
import { authMiddleware } from "@shared/middlewares/auth.middleware";
import { checkAllowedRoles } from "@shared/middlewares/role.middleware";

const router = Router();

/**
 * @swagger
 * /api/analytics/audit:
 *   post:
 *     summary: "Tạo một bản ghi Audit mới (Dùng nội bộ cho AI Service)"
 *     tags: [Analytics]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             properties:
 *               action: { type: string }
 *               doc_name: { type: string }
 *               details: { type: object }
 *               status: { type: string }
 *               timestamp: { type: string, format: date-time }
 *     responses:
 *       201: { description: "Created Successfully." }
 */
router.post("/api/analytics/audit", auditController.createAuditLog);

/**
 * @swagger
 * /api/analytics/audit:
 *   get:
 *     summary: "Lấy danh sách Audit logs (Chỉ Admin)"
 *     tags: [Analytics]
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200: { description: "Success." }
 */
router.get(
  "/api/analytics/audit",
  authMiddleware,
  checkAllowedRoles(["admin"]),
  auditController.getAuditLogs
);

export default router;
