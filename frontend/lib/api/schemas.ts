import { z } from 'zod';

// Document Extraction Schemas
export const ExtractRequestSchema = z.object({
  file: z.instanceof(File),
  ocrEngine: z.enum(['easyocr', 'vintern_vlm', 'hybrid', 'florence_vlm', 'glm', 'chandra']),
});

export const DocumentDataSchema = z.object({
  type: z.enum(['invoice', 'receipt', 'identity', 'contract', 'cadastral', 'other']),
  trustScore: z.number().min(0).max(100),
  validationFlags: z.array(z.string()),
  extractedData: z.record(z.unknown()),
  rawText: z.string(),
  confidence: z.number().min(0).max(1),
  processedMediaBase64: z.string().optional(),
  processedMediaUrl: z.string().optional(),
  mediaId: z.string().optional(),
  mediaUrl: z.string().optional(),
  predictionId: z.string().optional(),
});

export const ExtractResponseSchema = z.object({
  success: z.boolean(),
  data: DocumentDataSchema.optional(),
  error: z.string().optional(),
  processingTime: z.number(),
});

// Chat/VLM Schemas
export const ChatMessageSchema = z.object({
  role: z.enum(['user', 'assistant', 'system']),
  content: z.string(),
  timestamp: z.date(),
});

export const VLMParamsSchema = z.object({
  temperature: z.number().min(0).max(1),
  topP: z.number().min(0).max(1),
  topK: z.number().int().positive(),
  maxTokens: z.number().int().positive().optional(),
});

export const ChatRequestSchema = z.object({
  message: z.string(),
  fileContext: z.string().optional(),
  params: VLMParamsSchema,
  conversationId: z.string().optional(),
});

export const ChatResponseSchema = z.object({
  success: z.boolean(),
  message: z.string().optional(),
  conversationId: z.string(),
  error: z.string().optional(),
  tokensUsed: z.object({
    prompt: z.number(),
    completion: z.number(),
    total: z.number(),
  }).optional(),
});

// Compare Schemas
export const CompareRequestSchema = z.object({
  doc1: z.object({
    id: z.string(),
    content: z.string(),
  }),
  doc2: z.object({
    id: z.string(),
    content: z.string(),
  }),
});

export const ComparisonResultSchema = z.object({
  doc1Id: z.string(),
  doc2Id: z.string(),
  differences: z.array(z.object({
    field: z.string(),
    value1: z.unknown(),
    value2: z.unknown(),
    severity: z.enum(['low', 'medium', 'high']),
  })),
  similarityScore: z.number().min(0).max(100),
  htmlDiff: z.string(),
});

export const CompareResponseSchema = z.object({
  success: z.boolean(),
  result: ComparisonResultSchema.optional(),
  error: z.string().optional(),
});

// Metrics/Audit Schemas
export const MetricsSchema = z.object({
  documentsProcessed: z.number(),
  totalTokensUsed: z.number(),
  averageProcessingTime: z.number(),
  successRate: z.number().min(0).max(100),
  commonDocumentTypes: z.record(z.number()),
});

export const AuditLogSchema = z.object({
  id: z.string(),
  timestamp: z.date(),
  action: z.string(),
  userId: z.string().optional(),
  details: z.record(z.unknown()),
  status: z.enum(['success', 'error', 'pending']),
});

export const MetricsResponseSchema = z.object({
  success: z.boolean(),
  metrics: MetricsSchema.optional(),
  recentLogs: z.array(AuditLogSchema).optional(),
  error: z.string().optional(),
});

export const FieldEvalRowSchema = z.object({
  path: z.string(),
  predicted: z.unknown().optional(),
  expected: z.unknown().optional(),
  predicted_empty: z.boolean(),
  expected_empty: z.boolean(),
  status: z.string(),
  match_reason: z.string().optional(),
  similarity: z.number().optional(),
  profile: z.string().optional(),
});

export const FieldEvalSummarySchema = z.object({
  profile: z.string().optional(),
  target_fields: z.number().optional(),
  target_paths: z.array(z.string()).optional(),
  predicted_total_leaf_fields: z.number(),
  predicted_non_empty_fields: z.number(),
  expected_total_leaf_fields: z.number(),
  expected_non_empty_fields: z.number(),
  expected_non_empty_target_fields: z.number().optional(),
  matched_paths: z.number(),
  correct_fields: z.number(),
  incorrect_shared_fields: z.number(),
  unexpected_fields: z.number(),
  missing_fields: z.number(),
  coverage: z.number().optional(),
  precision: z.number(),
  recall: z.number(),
  f1: z.number(),
  correct_paths: z.array(z.string()),
  incorrect_paths: z.array(z.string()),
  missing_paths: z.array(z.string()),
  unexpected_paths: z.array(z.string()),
});

export const FieldEvalResponseSchema = z.object({
  success: z.boolean(),
  summary: FieldEvalSummarySchema,
  fields: z.array(FieldEvalRowSchema),
  predicted_flat: z.record(z.unknown()).optional(),
  expected_flat: z.record(z.unknown()).optional(),
});

export const FieldEvalSampleResponseSchema = z.object({
  success: z.boolean(),
  sample: z.unknown(),
  summary: FieldEvalSummarySchema,
  fields: z.array(FieldEvalRowSchema),
});

export const FieldEvalGroundTruthEntrySchema = z.object({
  sample_id: z.string(),
  source_file: z.string().nullable().optional(),
  ground_truth_file: z.string(),
  label_status: z.string().optional(),
}).passthrough();

export const FieldEvalGroundTruthIndexResponseSchema = z.object({
  success: z.boolean(),
  dataset: z.string().optional(),
  sample_count: z.number(),
  samples: z.array(FieldEvalGroundTruthEntrySchema),
});

export const FieldEvalGroundTruthResponseSchema = z.object({
  success: z.boolean(),
  sample_id: z.string(),
  source_file: z.string().nullable().optional(),
  label: FieldEvalGroundTruthEntrySchema.optional(),
  ground_truth: z.unknown(),
});

export const PaginationSchema = z.object({
  totalItems: z.coerce.number(),
  currentPage: z.coerce.number(),
  limit: z.coerce.number(),
  totalPages: z.coerce.number(),
});

export const MediaSchema = z.object({
  id: z.string(),
  name: z.string(),
  mediaPath: z.string().optional(),
  mediaUrl: z.string().optional(),
  type: z.string(),
  description: z.string().nullable().optional(),
  vectorPointIds: z.array(z.string()).optional(),
  creator_id: z.string().optional(),
  createdAt: z.string().or(z.date()),
  updatedAt: z.string().or(z.date()),
});

export const PaginatedMediaResponseSchema = z.object({
  data: z.array(MediaSchema),
  pagination: PaginationSchema,
});

// Type exports
export type ExtractRequest = z.infer<typeof ExtractRequestSchema>;
export type ExtractResponse = z.infer<typeof ExtractResponseSchema>;
export type DocumentData = z.infer<typeof DocumentDataSchema>;

export type ChatMessage = z.infer<typeof ChatMessageSchema>;
export type VLMParams = z.infer<typeof VLMParamsSchema>;
export type ChatRequest = z.infer<typeof ChatRequestSchema>;
export type ChatResponse = z.infer<typeof ChatResponseSchema>;

export type CompareRequest = z.infer<typeof CompareRequestSchema>;
export type ComparisonResult = z.infer<typeof ComparisonResultSchema>;
export type CompareResponse = z.infer<typeof CompareResponseSchema>;

export type Metrics = z.infer<typeof MetricsSchema>;
export type AuditLog = z.infer<typeof AuditLogSchema>;
export type FieldEvalRow = z.infer<typeof FieldEvalRowSchema>;
export type FieldEvalSummary = z.infer<typeof FieldEvalSummarySchema>;
export type FieldEvalResponse = z.infer<typeof FieldEvalResponseSchema>;
export type FieldEvalSampleResponse = z.infer<typeof FieldEvalSampleResponseSchema>;
export type FieldEvalGroundTruthEntry = z.infer<typeof FieldEvalGroundTruthEntrySchema>;
export type FieldEvalGroundTruthIndexResponse = z.infer<typeof FieldEvalGroundTruthIndexResponseSchema>;
export type FieldEvalGroundTruthResponse = z.infer<typeof FieldEvalGroundTruthResponseSchema>;

export type Media = z.infer<typeof MediaSchema>;
export type PaginatedMediaResponse = z.infer<typeof PaginatedMediaResponseSchema>;
export type MetricsResponse = z.infer<typeof MetricsResponseSchema>;
