import { randomUUID } from 'node:crypto';
import {
  DeleteObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { apiError } from '../i18n/errorCodes.js';
import {
  getR2Config,
  publicUrlForKey,
  storageKeyFromUrl,
  type R2Config,
} from './storageConfig.js';

/** Object names are unique and never reused, so browsers and the CDN can cache them forever. */
export const IMMUTABLE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

type fileResponse = {
  message: string;
  name: string;
  type: string;
  size: number;
  downloadURL: string;
};

type UploadValidationOptions = {
  maxFileSizeBytes?: number;
  allowedMimeTypes?: string[];
};

const ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'image/svg+xml',
];

const DEFAULT_MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024;

let client: { config: R2Config; s3: S3Client } | null = null;

/** Create the client on first use, so imports and tests do not need R2 credentials. */
function getStorage() {
  if (client) return client;
  const config = getR2Config();
  if (!config) return null;
  client = {
    config,
    s3: new S3Client({
      region: 'auto',
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
    }),
  };
  return client;
}

function formatMaxSize(maxBytes: number): string {
  const maxMb = maxBytes / (1024 * 1024);
  return Number.isInteger(maxMb) ? `${maxMb}` : maxMb.toFixed(1);
}

function validateImageFile(
  file: Express.Multer.File,
  options: UploadValidationOptions = {}
): void {
  const allowedMimeTypes = options.allowedMimeTypes ?? ALLOWED_MIME_TYPES;
  const maxFileSizeBytes =
    options.maxFileSizeBytes ?? DEFAULT_MAX_FILE_SIZE_BYTES;

  if (!allowedMimeTypes.includes(file.mimetype)) {
    throw apiError(
      'upload.invalidImageType',
      400,
      'Only image files are allowed (JPEG, PNG, GIF, WebP, SVG)'
    );
  }

  if (file.size > maxFileSizeBytes) {
    throw apiError(
      'upload.fileTooLarge',
      400,
      `File size exceeds the ${formatMaxSize(maxFileSizeBytes)}MB limit`,
      { max: formatMaxSize(maxFileSizeBytes) }
    );
  }
}

async function uploadFile(
  file: Express.Multer.File,
  options: UploadValidationOptions = {}
): Promise<fileResponse> {
  validateImageFile(file, options);

  const storage = getStorage();
  if (!storage) {
    console.error('R2 storage is not configured. Set the R2_* variables.');
    throw apiError('upload.storageFailed', 500, 'Error uploading file to storage');
  }

  const key = `${file.fieldname}s/${file.fieldname}-${Date.now()}-${randomUUID()}`;

  try {
    await storage.s3.send(
      new PutObjectCommand({
        Bucket: storage.config.bucket,
        Key: key,
        Body: file.buffer,
        ContentType: file.mimetype,
        CacheControl: IMMUTABLE_CACHE_CONTROL,
      })
    );
  } catch (error) {
    console.error('R2 upload error:', error);
    throw apiError('upload.storageFailed', 500, 'Error uploading file to storage');
  }

  return {
    message: 'File uploaded successfully',
    name: file.originalname,
    type: file.mimetype,
    size: file.size,
    downloadURL: publicUrlForKey(key, storage.config.publicUrl),
  };
}

export class FileUploadBatch {
  private oldUrls: string[] = [];

  private newUrls: string[] = [];

  private committed = false;

  remove(url?: string) {
    if (url) this.oldUrls.push(url);
  }

  async upload(file: Express.Multer.File, oldUrl?: string, options: UploadValidationOptions = {}) {
    const uploaded = await uploadFile(file, options);
    this.newUrls.push(uploaded.downloadURL);
    this.remove(oldUrl);
    return uploaded;
  }

  // Call only after the database stores the new URLs.
  async commit() {
    this.committed = true;
    await Promise.all(this.oldUrls.map(deleteFile));
  }

  async rollback() {
    if (!this.committed) await Promise.all(this.newUrls.map(deleteFile));
  }
}

/**
 * Delete a file from the R2 bucket.
 * URLs on other hosts, such as external links, are skipped.
 * Failures are logged and not thrown, so they do not block user updates.
 */
export async function deleteFile(fileUrl: string): Promise<void> {
  if (!fileUrl) return;

  const storage = getStorage();
  if (!storage) return;

  const key = storageKeyFromUrl(fileUrl, storage.config.publicUrl);
  if (!key) return;

  try {
    await storage.s3.send(
      new DeleteObjectCommand({ Bucket: storage.config.bucket, Key: key })
    );
  } catch (error) {
    console.error('Error deleting file from R2:', { url: fileUrl, error });
  }
}

export default uploadFile;
