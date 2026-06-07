import mongoose, { Schema, Document } from "mongoose";

export interface AuditLogDoc extends Document {
  action: string;
  docName?: string;
  details?: any;
  status: string;
  timestamp: Date;
  createdAt: Date;
  updatedAt: Date;
}

const auditLogSchema = new Schema(
  {
    action: { type: String, required: true },
    docName: { type: String, required: false },
    details: { type: Schema.Types.Mixed, required: false },
    status: { type: String, default: "success" },
    timestamp: { type: Date, default: Date.now },
  },
  {
    timestamps: true,
    collection: "auditlogs",
    toJSON: {
      virtuals: true,
      transform(doc: any, ret: any) {
        ret.id = ret._id.toString();
        delete ret._id;
        delete ret.__v;
      },
    },
  }
);

// Index for performance
auditLogSchema.index({ action: 1, timestamp: -1 });
auditLogSchema.index({ docName: 1 });

export const AuditLogModel = mongoose.model<AuditLogDoc>(
  "AuditLog",
  auditLogSchema
);
