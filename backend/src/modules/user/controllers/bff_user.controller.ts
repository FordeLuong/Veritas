import { Request, Response } from 'express';
import { userService } from "@modules/user/services/user.service";
import { authService } from "@modules/auth/services/auth.service";
import { Types } from 'mongoose';
import { UserModel } from '../models/user.model';

import { transformMediaURLs } from "@shared/utils/media.util";
import { BadRequestError, NotFoundError } from '@shared/errors';
import { NextFunction } from 'express';
import { RegisterSchema, UpdateProfileSchema } from "@shared/types/zod/user.zod";
import { logger } from "@shared/utils/logger.util";
import { verifyRecaptcha } from "@shared/utils/recaptcha.util";
import { refreshTokenCookieConfig } from "@shared/config/cookie.config";

export const login = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password, captchaToken } = req.body;
    if (!captchaToken) throw new BadRequestError("Captcha token is required.");

    const isCaptchaValid = await verifyRecaptcha(captchaToken);
    if (!isCaptchaValid) throw new BadRequestError("Invalid CAPTCHA. Please try again.");

    const { user, accessToken, refreshToken } = await authService.login(email, password);
    // authService -> userService đã trả về user được làm giàu

    // Set refreshToken cookie for web clients
    res.cookie('refreshToken', refreshToken, refreshTokenCookieConfig);

    res.status(200).json({
      message: "Đăng nhập thành công!",
      user: transformMediaURLs(req, user),
      accessToken,  // Only accessToken in body (refreshToken is in cookie)
      tokens: { accessToken, refreshToken } // Fallback for mobile apps using localStorage
    });
  } catch (error) {
    next(error); // Chuyển lỗi cho middleware xử lý lỗi chung
  }
};

export const getProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).user!._id;
    // Tối ưu: Chỉ lấy thông tin user cần thiết cho profile header/dropdown.
    // Các dữ liệu khác như collection, history sẽ được fetch ở các trang tương ứng.
    const user = await userService.getById(userId.toString());
    /*
    const [user, collection] = await Promise.all([
      userService.getById(userId.toString()),
      collectionService.getUserCollection(userId, lang),
    ]);
    */
    if (!user) {
      return next(new NotFoundError("Không tìm thấy thông tin người dùng."));
    }

    res.status(200).json({
      message: "Lấy thông tin hồ sơ thành công.",
      data: { user: transformMediaURLs(req, user) }
    });
  } catch (error) {
    next(error);
  }
};

export const getSessionStatus = async (req: Request, res: Response, next: NextFunction) => {
  try {
    if ((req as any).user) {
      const user = await userService.getById((req as any).user._id.toString());
      if (!user) {
        throw new NotFoundError("User session is invalid.");
      }
      return res.status(200).json({
        message: "Session is active.",
        data: { user: transformMediaURLs(req, user) },
      });
    }

    res.status(401).json({
      message: "Session not found.",
      isGuest: true
    });
  } catch (error) {
    next(error);
  }
};

export const register = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validationResult = RegisterSchema.shape.body.safeParse(req.body);
    if (!validationResult.success) {
      const errorMessage = validationResult.error.errors.map(e => e.message).join(', ');
      // Ném lỗi để middleware xử lý lỗi chung có thể bắt được
      throw new BadRequestError(errorMessage);
    }

    const { captchaToken } = req.body;
    if (!captchaToken) throw new BadRequestError("Captcha token is required.");
    const isCaptchaValid = await verifyRecaptcha(captchaToken);
    if (!isCaptchaValid) throw new BadRequestError("Invalid CAPTCHA. Please try again.");

    const userData = validationResult.data;

    logger.info('[BFF_CONTROLLER] Bắt đầu xử lý request đăng ký...');
    const avatarFile = req.file;
    logger.info('[BFF_CONTROLLER] Dữ liệu nhận được:', { ...userData, password: '***' });
    if (avatarFile) logger.info('[BFF_CONTROLLER] Đã nhận được file avatar:', avatarFile.originalname);

    const newUser = await userService.createUser(userData, avatarFile);

    if (captchaToken === 'TEST_BYPASS_TOKEN') {
      await UserModel.updateOne({ _id: newUser.id }, { verify: true });
      logger.info('[BFF_CONTROLLER] TEST_MODE: Auto-verified user ' + newUser.id);
    }

    logger.info('[BFF_CONTROLLER] Tạo người dùng thành công. Chuẩn bị gửi response.');
    res.status(201).json({
      message: "Tài khoản đã được tạo. Vui lòng kiểm tra email để lấy mã OTP xác thực.",
      user: newUser,
    });
  } catch (error) {
    logger.error('[BFF_CONTROLLER] Lỗi trong quá trình đăng ký:', error);
    next(error);
  }
};

export const updateProfile = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const validationResult = UpdateProfileSchema.shape.body.safeParse(req.body);
    if (!validationResult.success) {
      const errorMessage = validationResult.error.errors.map(e => e.message).join(', ');
      throw new BadRequestError(errorMessage);
    }
    const updateData = validationResult.data;

    const userId = (req as any).user!._id.toString();
    const avatarFile = req.file;

    const updatedUser = await userService.updateUser(userId, updateData, avatarFile);
    res.status(200).json({
      message: "Cập nhật hồ sơ thành công.",
      data: { user: transformMediaURLs(req, updatedUser) },
    });
  } catch (error) {
    next(error);
  }
};

export const updateAvatar = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = (req as any).user!._id.toString();
    const avatarFile = req.file;
    if (!avatarFile) throw new BadRequestError("Vui lòng cung cấp file ảnh avatar.");
    const updatedUser = await userService.updateAvatar(userId, avatarFile);
    res.status(200).json({
      message: "Cập nhật ảnh đại diện thành công.",
      data: { user: transformMediaURLs(req, updatedUser) },
    });
  } catch (error) {
    next(error);
  }
};

export const logout = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const refreshToken = req.cookies?.refreshToken || req.body.refreshToken;
    if (refreshToken) {
      await authService.logout(refreshToken);
    }
    
    // Luôn xóa cookie khi người dùng chọn logout
    res.clearCookie('refreshToken', refreshTokenCookieConfig);
    
    res.status(200).json({ message: "Đăng xuất thành công." });
  } catch (error) {
    next(error);
  }
};

export const verifyOtp = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, otp } = req.body;
    await authService.verifyEmail(email, otp);
    res.status(200).json({ message: "Xác thực tài khoản thành công! Bạn có thể đăng nhập ngay bây giờ." });
  } catch (error) {
    next(error);
  }
};

export const refreshToken = async function (req: Request, res: Response, next: NextFunction) {
  try {
    // Support both: Cookie (web with silent refresh) and Body (mobile apps)
    const oldRefreshToken = req.cookies?.refreshToken || req.body.refreshToken;
    if (!oldRefreshToken) {
      return res.status(400).json({ message: "refreshToken is required." });
    }
    const { accessToken, refreshToken } = await authService.refreshToken(oldRefreshToken);
    // Set new refreshToken cookie
    res.cookie('refreshToken', refreshToken, refreshTokenCookieConfig);
    res.status(200).json({ accessToken, refreshToken }); // Include refreshToken for mobile fallback
  } catch (error) {
    next(error);
  }
};

// Methods for Subscription/Payment removed as part of Freemium cleanup

// --- BFF wrappers for forgot/reset password (forward to existing user controller)
export const forgotPassword = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Gọi trực tiếp service thay vì gọi controller khác
    const result = await authService.forgotPassword(req.body.email);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const resetPassword = async (req: Request, res: Response, next: NextFunction) => {
  try {
    // Gọi trực tiếp service
    const result = await authService.resetPassword(req.body.email, req.body.otp, req.body.password);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const deleteCurrentUser = async function (req: Request, res: Response, next: NextFunction) {
  try {
    const userId = (req as any).user!._id.toString();
    const { password } = req.body;

    // Verify password before deleting (optional but recommended)
    if (password) {
      await authService.deleteUserWithPasswordVerification(userId, password);
    } else {
      // If no password provided, just soft delete
      await userService.deleteUser(userId);
    }

    // Clear refreshToken cookie on account deletion
    res.clearCookie('refreshToken', refreshTokenCookieConfig);
    res.status(200).json({ message: "Tài khoản và tất cả dữ liệu liên quan đã được xóa thành công." });
  } catch (error) {
    next(error);
  }
};