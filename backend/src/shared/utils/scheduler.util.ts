import cron from "node-cron";
import { emailService } from "@shared/services/email.service";
import { logger } from "./logger.util";

const tasks: cron.ScheduledTask[] = [];

export const startSchedulers = () => {
  // Lên lịch logic xử lý token mới nếu cần...



  logger.info("[SCHEDULER] All scheduled tasks started");
};

export const stopSchedulers = () => {
  tasks.forEach(task => task.stop());
  logger.info("[SCHEDULER] All scheduled tasks stopped");
};
