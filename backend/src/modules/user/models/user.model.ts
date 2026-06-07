import mongoose, { Document, Schema, Types } from "mongoose";

export type UserRole = "user" | "de" | "admin";
export type Plan = "free" | "starter" | "professional" | "enterprise";

export interface UnlockedAchievement {
  key: string;
  unlockedAt: Date;
}

export type UserDoc = Document & {
  // TK
  username: string;
  email: string;
  password: string;
  role: UserRole;

  // Thông tin cá nhân
  firstName?: string;
  lastName?: string;
  country?: string;
  city?: string;
  phoneNumber?: string;
  avatarPath?: string;
  address?: string;

  notification_settings: {
    email_alert: boolean;
  };

  // bao Mat
  verify: boolean;
  isDeleted: boolean;

  // Thư mục gốc của người dùng
  directory_id: Types.ObjectId;

  // Thành tích đã mở khóa
  achievements: UnlockedAchievement[];

  createdAt: Date;
  updatedAt: Date;
};

const userSchema = new Schema<UserDoc>(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      match: [/^[a-z0-9_]+$/, "Username không hợp lệ"],
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    password: { type: String, required: true, select: false, trim: true },
    role: {
      type: String,
      enum: ["user", "de", "admin"],
      default: "user",
      required: true,
    },
    firstName: { type: String, trim: true },
    lastName: { type: String, trim: true },
    country: { type: String, trim: true },
    city: { type: String, trim: true },
    phoneNumber: { type: String, trim: true },
    avatarPath: { type: String, trim: true },
    address: { type: String, trim: true },
    notification_settings: {
      email_alert: { type: Boolean, default: true },
    },
    verify: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false, select: false },

    achievements: [
      {
        _id: false,
        key: { type: String, required: true },
        unlockedAt: { type: Date, required: true, default: Date.now },
      },
    ],
  },
  {
    timestamps: { createdAt: "createdAt", updatedAt: "updatedAt" },
    collection: "users",
    toJSON: {
      virtuals: true,
      transform: (doc: any, ret: any) => {
        ret.id = ret._id.toString();
        ret._id = ret._id.toString();

        if (ret.directory_id) {
          ret.directory_id = ret.directory_id.toString();
        }

        delete ret.__v;
        delete ret.password;
        delete ret.isDeleted;
      },
    },
    toObject: {
      transform(doc: any, ret: any) {
        ret.id = ret._id.toString();
        ret._id = ret._id.toString();

        if (ret.directory_id) {
          ret.directory_id = ret.directory_id.toString();
        }

        delete ret.__v;
        delete ret.password;
        delete ret.isDeleted;
      },
    },
  }
);

export const UserModel = mongoose.model<UserDoc>("User", userSchema);
