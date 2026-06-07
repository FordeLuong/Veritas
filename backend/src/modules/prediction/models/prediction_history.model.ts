import mongoose, { Schema, Document, Types } from "mongoose";
import { MediaDoc } from "@modules/medias/models/medias.model";
import { UserDoc } from "@modules/user/models/user.model";

export type PredictionHistoryDoc = Document & {
  user?: UserDoc;
  media: MediaDoc;
  mediaPath: string;
  modelUsed: string;
  source: 'image_upload' | 'video_upload' | 'stream_capture' | 'url_input';
  document_type?: string;
  extracted_data: any;
  processedMediaPath?: string;
  processingTime?: number;
  isCorrect: boolean | null;
  isDeleted: boolean;
  vectorPointIds: string[];
  createdAt: Date;
  updatedAt: Date;
  feedback?: Types.ObjectId;
};

const predictionHistorySchema = new Schema<PredictionHistoryDoc>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: false,
      index: true,
    },
    media: {
      type: Schema.Types.ObjectId,
      ref: "Media",
      required: true,
      index: true,
    },
    mediaPath: { type: String, required: true },
    modelUsed: { type: String, required: true },
    source: {
      type: String,
      enum: ['image_upload', 'video_upload', 'stream_capture', 'url_input'],
      required: true,
    },
    document_type: { type: String, required: false },
    extracted_data: { type: Schema.Types.Mixed, required: true },
    processedMediaPath: { type: String, required: false },
    processingTime: { type: Number, required: false },
    isCorrect: { type: Boolean, default: null },
    isDeleted: { type: Boolean, default: false, index: true, select: false },
    vectorPointIds: { type: [String], default: [] },
  },
  {
    timestamps: { createdAt: "createdAt", updatedAt: "updatedAt" },
    collection: "prediction_histories",
    toJSON: {
      transform: (doc: any, ret: any) => {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        delete ret.isDeleted;
      },
    },
    toObject: {
      virtuals: true,
      transform: (doc: any, ret: any) => {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
        delete ret.isDeleted;
      },
    },
  }
);
predictionHistorySchema.virtual('feedback', {
  ref: 'Feedback',
  localField: '_id',
  foreignField: 'prediction_id',
  justOne: true,
});

// Index cho việc sort theo thời gian (Dashboard/History)
predictionHistorySchema.index({ createdAt: -1 });

export const PredictionHistoryModel = mongoose.model<PredictionHistoryDoc>(
  "PredictionHistory",
  predictionHistorySchema
);