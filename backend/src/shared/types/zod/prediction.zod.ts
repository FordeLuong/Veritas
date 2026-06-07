import { z } from "zod";
import { objectIdSchema } from "./user.zod";

export const HistoryIdParamsSchema = z.object({
  id: objectIdSchema,
});

export const GetHistoriesQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().optional(),
});

export const GetAdminHistoriesQuerySchema = GetHistoriesQuerySchema.extend({
  userId: objectIdSchema.optional(),
  search: z.string().optional(),
});

export const DeleteHistoryQuerySchema = z.object({
  hard: z.enum(['true', 'false']).optional(),
});

export const PredictUrlSchema = z.object({
  body: z.object({
    url: z.string().url({ message: "URL không hợp lệ" }),
  }),
});

export const FeedbackSchema = z.object({
  body: z.object({
    isCorrect: z.boolean(),
    submittedLabel: z.string().optional(),
    notes: z.string().optional(),
  }),
  params: z.object({
    id: objectIdSchema,
  }),
});

export const ChatSchema = z.object({
  body: z.object({
    message: z.string().min(1, "Tin nhắn không được để trống"),
  }),
  params: z.object({
    historyId: z.string().min(1, "ID không hợp lệ"),
  }),
});
