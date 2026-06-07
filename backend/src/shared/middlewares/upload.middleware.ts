import multer from "multer";
import { Request, Response, NextFunction } from "express";
import fs from "fs";
import path from "path";
import { v4 as uuidv4 } from "uuid";
import { validateFileMagicBytes, validateMultipleFiles } from "@shared/utils/file-validation.util";

// Ensure temp directory exists
const TEMP_UPLOAD_DIR = path.join(__dirname, "../../public/uploads/temp");
if (!fs.existsSync(TEMP_UPLOAD_DIR)) {
  fs.mkdirSync(TEMP_UPLOAD_DIR, { recursive: true });
}

const ALLOWED_DOC_TYPES = [
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
];

const MAX_IMAGE_SIZE = 20 * 1024 * 1024; // 20MB
const MAX_DOC_SIZE = 20 * 1024 * 1024; // 20MB
const MAX_FILES = 10;

const fileFilter = (req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  if (file.mimetype.startsWith("image/")) {
    (req as any).mediaType = "image";
    cb(null, true);
  } else if (ALLOWED_DOC_TYPES.includes(file.mimetype)) {
    (req as any).mediaType = "document";
    cb(null, true);
  } else {
    cb(new Error("Định dạng file không được hỗ trợ! Chỉ cho phép hình ảnh và tài liệu (PDF, DOCX)."));
  }
};

const avatarFileFilter = (req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
  if (file.mimetype.startsWith("image/")) {
    cb(null, true);
  } else {
    cb(new Error("Chỉ hỗ trợ định dạng file ảnh cho avatar!"));
  }
};

const MAX_GLOBAL_FILE_SIZE = MAX_IMAGE_SIZE;

// Configure Disk Storage
const diskStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, TEMP_UPLOAD_DIR);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = `${Date.now()}-${uuidv4()}`;
    const ext = path.extname(file.originalname);
    cb(null, `${file.fieldname}-${uniqueSuffix}${ext}`);
  },
});

/**
 * Middleware wrapper để validate magic bytes sau khi upload
 * Đảm bảo file thực sự đúng định dạng, không bị giả mạo MIME type
 */
function withMagicBytesValidation(uploadMiddleware: any) {
  return function (req: Request, res: Response, next: NextFunction) {
    uploadMiddleware(req, res, function (err: any) {
      if (err) {
        return next(err);
      }

      // Validate single file
      if (req.file) {
        const mediaType = (req as any).mediaType;
        let limit = MAX_GLOBAL_FILE_SIZE;

        if (mediaType === 'image') limit = MAX_IMAGE_SIZE;
        else if (mediaType === 'document') limit = MAX_DOC_SIZE;

        if (req.file.size > limit) {
          try { fs.unlinkSync(req.file.path); } catch { /* ignore */ }
          return res.status(400).json({
            success: false,
            error: {
              message: `File quá lớn. Giới hạn cho ${mediaType} là ${limit / (1024 * 1024)}MB.`,
              code: 'FILE_TOO_LARGE'
            }
          });
        }

        if (!validateFileMagicBytes(req.file.path, req.file.mimetype)) {
          // Xóa file giả mạo
          try {
            fs.unlinkSync(req.file.path);
          } catch { /* ignore */ }

          return res.status(400).json({
            success: false,
            error: {
              message: 'File không hợp lệ. Định dạng file không khớp với nội dung thực tế.',
              code: 'INVALID_FILE_FORMAT'
            }
          });
        }
      }

      // Validate multiple files
      if (req.files && Array.isArray(req.files)) {
        const mediaType = (req as any).mediaType;
        let limit = MAX_GLOBAL_FILE_SIZE;
        if (mediaType === 'image') limit = MAX_IMAGE_SIZE;
        else if (mediaType === 'document') limit = MAX_DOC_SIZE;

        const files = req.files as Express.Multer.File[];

        // Size check for multiple files
        for (const f of files) {
          if (f.size > limit) {
            // Cleanup all files if any is too large
            files.forEach(fileToDel => { try { fs.unlinkSync(fileToDel.path); } catch { /* ignore */ } });
            return res.status(400).json({
              success: false,
              error: {
                message: `Một hoặc nhiều file quá lớn. Giới hạn cho ${mediaType} là ${limit / (1024 * 1024)}MB.`,
                code: 'FILE_TOO_LARGE'
              }
            });
          }
        }

        const validation = validateMultipleFiles(files);
        if (!validation.isValid) {
          // Cleanup
          files.forEach(f => { try { fs.unlinkSync(f.path); } catch { /* ignore */ } });
          return res.status(400).json({
            success: false,
            error: {
              message: `Một hoặc nhiều file không hợp lệ: ${validation.invalidFiles.join(', ')}`,
              code: 'INVALID_FILE_FORMAT',
              details: validation.invalidFiles
            }
          });
        }
      }

      next();
    });
  };
}

// --- Tạo multer instances gốc ---
const _uploadSingle = multer({
  storage: diskStorage,
  fileFilter: fileFilter,
  limits: { fileSize: MAX_GLOBAL_FILE_SIZE },
}).single("file");

const _uploadMultiple = multer({
  storage: diskStorage,
  fileFilter: fileFilter,
  limits: { fileSize: MAX_GLOBAL_FILE_SIZE, files: MAX_FILES },
}).array("files", MAX_FILES);

const _uploadAvatar = multer({
  storage: multer.memoryStorage(),
  fileFilter: avatarFileFilter,
  limits: { fileSize: 5 * 1024 * 1024 },
}).single("avatar");

const _uploadCompare = multer({
  storage: diskStorage,
  fileFilter: fileFilter,
  limits: { fileSize: MAX_GLOBAL_FILE_SIZE },
}).fields([
  { name: "file_a", maxCount: 1 },
  { name: "file_b", maxCount: 1 },
]);

const _uploadModelFiles = multer({
  storage: diskStorage,
  limits: { fileSize: 500 * 1024 * 1024 },
}).single('modelFile');

// --- Export với magic bytes validation ---
export const uploadSingle = withMagicBytesValidation(_uploadSingle);
export const uploadMultiple = withMagicBytesValidation(_uploadMultiple);
export const uploadCompare = withMagicBytesValidation(_uploadCompare);


// Avatar dùng memory storage nên không cần validate magic bytes (sẽ phải validate khác)
export const uploadAvatar = _uploadAvatar;

// Model files không cần validate magic bytes
export const uploadModelFiles = _uploadModelFiles;
