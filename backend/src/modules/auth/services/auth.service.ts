import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { userService, EnrichedUser } from "@modules/user/services/user.service";
import { UserModel, UserDoc } from "@modules/user/models/user.model";
import {
  NotAuthorizedError,
  BadRequestError,
  ConflictError,
  NotFoundError,
} from "@shared/errors";
import { OtpModel, OtpType } from "@modules/auth/models/otp.model";
import { emailService } from "@shared/services/email.service";
import crypto from "crypto";
import { redisClient } from "@shared/utils/redis.util";
import { REDIS_KEYS } from "@shared/constants/redis.constants";
import { logger } from "@shared/utils/logger.util";
import { tokenConfig } from "@shared/config/token.config";

const generateJti = () => crypto.randomBytes(16).toString("hex");

const generateTokens = (user: EnrichedUser | UserDoc, jti: string) => {
  const accessToken = jwt.sign(
    { id: user.id, role: user.role },
    tokenConfig.access.secret,
    {
      expiresIn: tokenConfig.access.expirationSeconds,
    }
  );
  const refreshToken = jwt.sign(
    { id: user.id, jti },
    tokenConfig.refresh.secret,
    {
      expiresIn: tokenConfig.refresh.expirationSeconds,
    }
  );
  return { accessToken, refreshToken };
};

async function saveOtp(email: string, otp: string, type: OtpType) {
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
  await OtpModel.create({ email, otp, type, expiresAt });
}

export const authService = {
  async login(
    email: string,
    password: string
  ): Promise<{
    user: Awaited<ReturnType<typeof userService.getById>>;
    accessToken: string;
    refreshToken: string;
  }> {
    const cleanEmail = email.trim().toLowerCase();
    const userWithPassword = await UserModel.findOne({
      email: cleanEmail,
      isDeleted: false,
    }).select("+password");

    if (!userWithPassword || !userWithPassword.password) {
      throw new NotAuthorizedError("Email hoặc mật khẩu không chính xác.");
    }

    const isMatch = await bcrypt.compare(password, userWithPassword.password);
    if (!isMatch) {
      throw new NotAuthorizedError("Email hoặc mật khẩu không chính xác.");
    }

    if (!userWithPassword.verify) {
      try {
        await this.resendVerificationOtp(userWithPassword.email);
        throw new BadRequestError(
          "Tài khoản chưa được xác thực. Mã OTP mới đã được gửi đến email của bạn."
        );
      } catch (error: any) {
        if (error instanceof BadRequestError) throw error;
        throw new BadRequestError(
          "Tài khoản chưa xác thực. Vui lòng chọn 'Đăng ký' lại bằng email này để nhận mã mới."
        );
      }
    }

    const enrichedUser = await userService.getById(userWithPassword.id);
    if (!enrichedUser) {
      throw new NotFoundError("Lỗi hệ thống: Không lấy được thông tin người dùng.");
    }

    const jti = generateJti();
    const { accessToken, refreshToken } = generateTokens(enrichedUser, jti);

    if (redisClient && redisClient.isOpen) {
      const key = `${REDIS_KEYS.REFRESH_TOKEN_PREFIX}${enrichedUser.id}`;
      await redisClient.sAdd(key, jti);
      await redisClient.expire(key, tokenConfig.refresh.expirationSeconds);
    } else if (redisClient) {
      logger.warn(`[AuthService] Redis is closed, skipping stateful token storage for user: ${enrichedUser.id}`);
    }

    return { user: enrichedUser, accessToken, refreshToken };
  },

  async logout(refreshToken: string): Promise<void> {
    if (!refreshToken) throw new BadRequestError("Refresh token là bắt buộc.");
    if (!redisClient || !redisClient.isOpen) {
      logger.warn("[AuthService] Redis is closed or not available, logout skipping stateful cleanup.");
      return;
    }

    try {
      const decoded = jwt.verify(refreshToken, tokenConfig.refresh.secret) as {
        id: string;
        jti: string;
      };

      const key = `${REDIS_KEYS.REFRESH_TOKEN_PREFIX}${decoded.id}`;
      await redisClient.sRem(key, decoded.jti);

    } catch (error) {
      logger.warn("Logout with invalid/expired token ignored.");
    }
  },

  async refreshToken(
    oldRefreshToken: string
  ): Promise<{ accessToken: string; refreshToken: string }> {
    if (!oldRefreshToken) {
      throw new BadRequestError("Refresh token là bắt buộc.");
    }

    // fallback when redis is closed
    const isRedisDown = !redisClient || !redisClient.isOpen;
    if (isRedisDown) {
      logger.warn("[AuthService] Redis is down. Falling back to stateless JWT refresh.");
    }

    let decoded: { id: string; jti: string };
    try {
      decoded = jwt.verify(oldRefreshToken, tokenConfig.refresh.secret) as {
        id: string;
        jti: string;
      };
    } catch (error) {
      throw new NotAuthorizedError("Refresh token không hợp lệ hoặc đã hết hạn.");
    }

    const { id: userId, jti: oldJti } = decoded;
    const key = `${REDIS_KEYS.REFRESH_TOKEN_PREFIX}${userId}`;
    const graceKey = `${REDIS_KEYS.USED_JTI_PREFIX}${oldJti}`;

    // --- Stateful checks (If Redis is UP) ---
    if (!isRedisDown) {
      // 1. Kiểm tra xem token này có trong danh sách hợp lệ không
      const isTokenValid = await redisClient!.sIsMember(key, oldJti);

      if (!isTokenValid) {
        // 2. Nếu không có, kiểm tra xem nó có vừa mới được dùng (Grace Period) không
        const cached = await redisClient!.get(graceKey);
        if (cached) {
          logger.info(`[AuthService] Sử dụng cached tokens cho JTI cũ: ${oldJti} (Grace period)`);
          const [cachedAccess, cachedRefresh] = cached.split(":");
          return { accessToken: cachedAccess, refreshToken: cachedRefresh };
        }

        // 3. Nếu thực sự không hợp lệ và không trong grace period -> Token Reuse Attack!
        await redisClient!.del(key);
        throw new NotAuthorizedError(
          "Phiên đăng nhập không hợp lệ (Token Reuse). Vui lòng đăng nhập lại."
        );
      }

      // 4. Xóa JTI cũ khỏi tập hợp token hợp lệ
      await redisClient!.sRem(key, oldJti);
    }

    const user = await userService.getById(userId);
    if (!user) throw new NotAuthorizedError("Người dùng không tồn tại.");

    const newJti = generateJti();
    const { accessToken, refreshToken: newRefreshToken } = generateTokens(
      user,
      newJti
    );

    // --- Update Persistent State (If Redis is UP) ---
    if (!isRedisDown) {
      // 5. Thêm JTI mới và lưu mã cũ vào Grace Period cache (30 giây)
      await redisClient!.sAdd(key, newJti);
      await redisClient!.expire(key, tokenConfig.refresh.expirationSeconds);

      // Cache kết quả mới để phục vụ các request đồng thời khác đang cầm oldJti
      await redisClient!.set(graceKey, `${accessToken}:${newRefreshToken}`, {
        EX: 30 // 30 giây là đủ cho các race conditions đồng thời
      });
    }

    return { accessToken, refreshToken: newRefreshToken };
  },

  async resendVerificationOtp(email: string, language: 'vi' | 'en' = 'vi') {
    const user = await userService.getByEmail(email);
    if (!user) {
      throw new ConflictError("Không tìm thấy người dùng với email này.");
    }
    if (user.verify) {
      throw new BadRequestError("Tài khoản này đã được xác thực.");
    }

    const otp = crypto.randomInt(100000, 999999).toString();
    await saveOtp(email, otp, OtpType.EMAIL_VERIFICATION);

    await emailService.sendVerificationOtp({
      to: email,
      otp,
      userName: user.firstName || user.username || (language === 'vi' ? 'bạn' : 'there'),
      language,
    });

    return { message: "OTP xác thực đã được gửi lại đến email của bạn." };
  },

  async verifyEmail(email: string, otp: string) {
    const existingOtp = await OtpModel.findOne({
      email,
      otp,
      type: OtpType.EMAIL_VERIFICATION,
    });
    if (!existingOtp) {
      throw new BadRequestError("OTP không hợp lệ hoặc đã hết hạn.");
    }
    const userDoc = await UserModel.findOne({ email, isDeleted: false });
    if (!userDoc) {
      throw new ConflictError("Không tìm thấy người dùng.");
    }

    userDoc.verify = true;
    await userDoc.save();
    await OtpModel.deleteMany({ email, type: OtpType.EMAIL_VERIFICATION });
    return { message: "Xác thực email thành công." };
  },

  async forgotPassword(email: string, language: 'vi' | 'en' = 'vi') {
    const user = await userService.getByEmail(email).catch(() => null);
    if (!user) {
      return {
        message: language === 'vi'
          ? "Nếu tài khoản tồn tại, một mã OTP sẽ được gửi đến email của bạn."
          : "If the account exists, an OTP will be sent to your email.",
      };
    }

    const otp = crypto.randomInt(100000, 999999).toString();
    await saveOtp(email, otp, OtpType.PASSWORD_RESET);

    await emailService.sendPasswordResetOtp({
      to: email,
      otp,
      userName: user.firstName || user.username || (language === 'vi' ? 'bạn' : 'there'),
      language,
    });

    return {
      message: language === 'vi'
        ? "Nếu tài khoản tồn tại, một mã OTP sẽ được gửi đến email của bạn."
        : "If the account exists, an OTP will be sent to your email.",
    };
  },

  async resetPassword(email: string, otp: string, newPassword: string) {
    const existingOtp = await OtpModel.findOne({
      email,
      otp,
      type: OtpType.PASSWORD_RESET,
    });
    if (!existingOtp) {
      throw new BadRequestError("OTP không hợp lệ hoặc đã hết hạn.");
    }

    const userDoc = await UserModel.findOne({ email, isDeleted: false }).select("+password");
    if (!userDoc) {
      throw new ConflictError("Không tìm thấy người dùng.");
    }

    // Hash the new password before saving
    const hashedPassword = await bcrypt.hash(newPassword, 10);
    userDoc.password = hashedPassword;
    await userDoc.save();

    await OtpModel.deleteMany({ email, type: OtpType.PASSWORD_RESET });

    if (redisClient && redisClient.isOpen) {
      const key = `${REDIS_KEYS.REFRESH_TOKEN_PREFIX}${userDoc._id}`;
      await redisClient.del(key);
    }

    return { message: "Mật khẩu đã được đặt lại thành công." };
  },

  async deleteUserWithPasswordVerification(userId: string, passwordToCheck: string) {
    if (!passwordToCheck) {
      throw new BadRequestError("Vui lòng cung cấp mật khẩu để xác nhận xóa tài khoản.");
    }

    const userWithPassword = await UserModel.findById(userId).select('+password');

    if (!userWithPassword || !userWithPassword.password) {
      throw new NotFoundError("Không tìm thấy người dùng hoặc tài khoản không có mật khẩu.");
    }

    const isMatch = await bcrypt.compare(passwordToCheck, userWithPassword.password);
    if (!isMatch) {
      throw new NotAuthorizedError("Mật khẩu không chính xác.");
    }

    await userService.deleteUser(userId);
  },
};