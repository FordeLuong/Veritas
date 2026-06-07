import { Request } from 'express';
import fs from 'fs';
import path from 'path';
import { v2 as cloudinary } from 'cloudinary';
import { logger } from './logger.util';

// Initialize Cloudinary if configured
if (process.env.UPLOAD_STORAGE_MODE === 'cloudinary') {
    cloudinary.config({
        cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
        api_key: process.env.CLOUDINARY_API_KEY,
        api_secret: process.env.CLOUDINARY_API_SECRET
    });
}

const PDF_EXTENSIONS = new Set(['.pdf']);

const shouldUseCloudinaryForFile = (filePathOrExt?: string): boolean => {
    if (process.env.UPLOAD_STORAGE_MODE !== 'cloudinary') return false;
    const ext = path.extname(filePathOrExt || '').toLowerCase();

    // Keep an emergency switch in case a Cloudinary account blocks PDF delivery.
    // Default stays Cloudinary because the app expects files to be portable.
    if (PDF_EXTENSIONS.has(ext) && process.env.CLOUDINARY_DISABLE_PDF_UPLOAD === 'true') {
        return false;
    }

    return true;
};

const isPdfFile = (filePathOrExt?: string): boolean => {
    return PDF_EXTENSIONS.has(path.extname(filePathOrExt || '').toLowerCase());
};

const resolveCloudinaryResourceType = (
    filePathOrExt?: string,
    requestedType: 'image' | 'raw' = 'image'
): 'image' | 'raw' => {
    if (!filePathOrExt) return requestedType;
    const ext = path.extname(filePathOrExt).toLowerCase();
    if (PDF_EXTENSIONS.has(ext)) return 'raw';
    return requestedType;
};

const buildCloudinaryUploadOptions = (
    baseOptions: Record<string, any>,
    access_mode?: string
): Record<string, any> => {
    // Cloudinary does not accept `private` as an access_mode value. The current
    // local fallback also stores these files under public/uploads, so omit the
    // invalid directive and let Cloudinary use the default upload delivery type.
    if (access_mode && access_mode !== 'private') {
        return { ...baseOptions, access_mode };
    }
    return baseOptions;
};

// === Local & Cloud upload functions ===

export const saveBufferToLocal = async (
    buffer: Buffer, 
    folder: string, 
    resource_type: 'image' = 'image', 
    access_mode?: string
): Promise<{ secure_url: string; public_id: string; format?: string }> => {
    if (shouldUseCloudinaryForFile()) {
        try {
            const rootFolder = process.env.CLOUDINARY_ROOT_FOLDER || 'veritas';
            const cleanFolder = folder.replace('public/uploads/', '').replace(/^\/+/, '');
            const cloudinaryFolder = `${rootFolder}/${cleanFolder}`;
            
            console.log(`\x1b[35m[Cloudinary] Starting buffer upload to folder: ${cloudinaryFolder}...\x1b[0m`);
            
            const result = await new Promise<any>((resolve, reject) => {
                const effectiveResourceType = resolveCloudinaryResourceType(undefined, resource_type as 'image' | 'raw');
                const stream = cloudinary.uploader.upload_stream(
                    buildCloudinaryUploadOptions({
                        folder: cloudinaryFolder,
                        resource_type: effectiveResourceType,
                        type: 'upload',
                    }, access_mode),
                    (error, result) => {
                        if (error) reject(error);
                        else resolve(result);
                    }
                );
                stream.end(buffer);
            });
            
            console.log(`\x1b[32m[Cloudinary] Buffer upload SUCCESSFUL! URL: ${result.secure_url}\x1b[0m`);
            
            return {
                secure_url: result.secure_url,
                public_id: result.public_id,
                format: result.format
            };
        } catch (error) {
            console.error('\x1b[31m[Cloudinary Buffer Upload Error] Falling back to local storage:\x1b[0m', error);
        }
    }

    const uploadDir = path.join(__dirname, '..', '..', folder);
    if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
    }
    
    const ext = 'jpg';
    const filename = `${Date.now()}_${Math.random().toString(36).substring(7)}.${ext}`;
    const fullPath = path.join(uploadDir, filename);
    
    await fs.promises.writeFile(fullPath, buffer);
    
    const relativePath = folder.replace(/^\/+/, '') + '/' + filename;
    return {
        secure_url: relativePath,
        public_id: filename.replace(`.${ext}`, ''),
        format: ext
    };
};

export const saveFileToLocal = async (
    filePath: string, 
    public_id_without_ext: string, 
    folder: string, 
    resource_type: 'image' = 'image', 
    access_mode?: string
): Promise<{ secure_url: string; public_id: string; format?: string }> => {
    const isPdf = isPdfFile(filePath);
    if (isPdf) {
        logger.info(
            `[PDF_FILE] saveFileToLocal:start original=${path.basename(filePath)} public_id=${public_id_without_ext} folder=${folder} upload_mode=${process.env.UPLOAD_STORAGE_MODE || 'local'} cloudinary_pdf_disabled=${process.env.CLOUDINARY_DISABLE_PDF_UPLOAD === 'true'}`
        );
    }

    if (shouldUseCloudinaryForFile(filePath)) {
        try {
            const rootFolder = process.env.CLOUDINARY_ROOT_FOLDER || 'veritas';
            const cleanFolder = folder.replace('public/uploads/', '').replace(/^\/+/, '');
            const cloudinaryFolder = `${rootFolder}/${cleanFolder}`;
            const fileBaseName = path.basename(filePath);
            
            console.log(`\x1b[35m[Cloudinary] Starting file upload: ${fileBaseName} -> folder: ${cloudinaryFolder}...\x1b[0m`);
            
            const effectiveResourceType = resolveCloudinaryResourceType(filePath, resource_type as 'image' | 'raw');
            const result = await cloudinary.uploader.upload(filePath, buildCloudinaryUploadOptions({
                public_id: public_id_without_ext,
                folder: cloudinaryFolder,
                resource_type: effectiveResourceType,
                type: 'upload',
            }, access_mode));
            
            console.log(
                `\x1b[32m[Cloudinary] File upload SUCCESSFUL! URL: ${result.secure_url} | resource_type=${effectiveResourceType} | type=${result.type}\x1b[0m`
            );

            if (isPdf) {
                logger.info(
                    `[PDF_FILE] saveFileToLocal:cloudinary_success url=${result.secure_url} public_id=${result.public_id} resource_type=${effectiveResourceType} type=${result.type} format=${result.format}`
                );
            }
            
            return {
                secure_url: result.secure_url,
                public_id: result.public_id,
                format: result.format
            };
        } catch (error) {
            console.error('\x1b[31m[Cloudinary File Upload Error] Falling back to local storage:\x1b[0m', error);
            if (isPdf) {
                logger.warn(
                    `[PDF_FILE] saveFileToLocal:cloudinary_failed_fallback_local error=${error instanceof Error ? error.message : String(error)}`
                );
            }
        }
    } else if (isPdf && process.env.UPLOAD_STORAGE_MODE === 'cloudinary') {
        logger.info('[PDF_FILE] saveFileToLocal:skip_cloudinary_pdf_upload_disabled storage=local');
    }

    const uploadDir = path.join(__dirname, '..', '..', folder);
    if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
    }
    
    const ext = path.extname(filePath) || '.jpg';
    const filename = `${public_id_without_ext}${ext}`;
    const fullPath = path.join(uploadDir, filename);
    
    await fs.promises.copyFile(filePath, fullPath);
    
    const relativePath = folder.replace(/^\/+/, '') + '/' + filename;
    if (isPdf) {
        logger.info(
            `[PDF_FILE] saveFileToLocal:local_success relativePath=${relativePath} fullPath=${fullPath}`
        );
    }
    return {
        secure_url: relativePath,
        public_id: public_id_without_ext,
        format: ext.replace('.', '')
    };
};

export const saveMultipleFilesToLocal = async (
    files: Express.Multer.File[],
    folder: string,
    resource_type: 'image' = 'image'
): Promise<string[]> => {
    const urls: string[] = [];

    for (const file of files) {
        const public_id = `${Date.now()}_${Math.random().toString(36).substring(7)}`;
        const result = await saveFileToLocal(
            file.path,
            public_id,
            folder,
            resource_type,
            'public'
        );
        urls.push(result.secure_url);

        // Clean up temp file
        if (file.path && fs.existsSync(file.path)) {
            fs.promises.unlink(file.path).catch(() => { });
        }
    }

    return urls;
};

// === URL Transformation Logic ===

const transformPaths = (data: any, baseUrl: string): any => {
    if (data === null || typeof data !== 'object' || data instanceof Date) return data;
    if (Array.isArray(data)) return data.map(item => transformPaths(item, baseUrl));

    const obj = typeof data.toObject === 'function' ? data.toObject() : { ...data };

    const createUrl = (dbPath: string) => {
        if (!dbPath) return dbPath;
        if (dbPath.startsWith('http://') || dbPath.startsWith('https://') || dbPath.startsWith('data:')) return dbPath;
        const cleanPath = dbPath.startsWith('/') ? dbPath : `/${dbPath}`;
        return `${baseUrl}${cleanPath.replace(/\\/g, "/")}`;
    }

    if (typeof obj.mediaPath === 'string') {
        obj.mediaUrl = createUrl(obj.mediaPath); 
        delete obj.mediaPath;
    }

    if (typeof obj.imagePath === 'string') {
        obj.imageUrl = createUrl(obj.imagePath);
        delete obj.imagePath;
    }

    if (typeof obj.avatarPath === 'string') {
        obj.avatarUrl = createUrl(obj.avatarPath);
        delete obj.avatarPath;
    }

    if (typeof obj.processedMediaPath === 'string') {
        obj.processedMediaUrl = createUrl(obj.processedMediaPath);
        delete obj.processedMediaPath;
    }

    for (const key in obj) {
        if (Object.prototype.hasOwnProperty.call(obj, key)) {
            if ((key === 'url' || key === 'photos') && (typeof obj[key] === 'string' || Array.isArray(obj[key]))) {
                 if (key === 'photos' && Array.isArray(obj[key])) {
                     obj[key] = obj[key].map((p: string) => createUrl(p));
                 } else if (typeof obj[key] === 'string') {
                     obj[key] = createUrl(obj[key]);
                 }
            } else {
                 obj[key] = transformPaths(obj[key], baseUrl);
            }
        }
    }

    return obj;
};

export const transformMediaURLs = (req: Request, data: any): any => {
    const host = req.get('host');
    const protocol = req.headers['x-forwarded-proto'] || req.protocol;
    const baseUrl = `${protocol}://${host}`;
    
    if (Array.isArray(data)) {
        return data.map(item => transformPaths(item, baseUrl));
    }
    return transformPaths(data, baseUrl);
};
