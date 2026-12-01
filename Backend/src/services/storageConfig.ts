export interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  /** Public origin of the bucket custom domain, without a trailing slash. */
  publicUrl: string;
}

export function getR2Config(): R2Config | null {
  const accountId = process.env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
  const bucket = process.env.R2_BUCKET?.trim();
  const publicUrl = process.env.R2_PUBLIC_URL?.trim().replace(/\/+$/, '');
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicUrl) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucket, publicUrl };
}

/** Host name of the public bucket domain, or null when R2 is not configured. */
export function getStoragePublicHost(): string | null {
  const publicUrl = process.env.R2_PUBLIC_URL?.trim();
  if (!publicUrl) return null;
  try {
    return new URL(publicUrl).hostname;
  } catch {
    return null;
  }
}

/** Return the object key of a URL on the public bucket domain, or null for other URLs. */
export function storageKeyFromUrl(fileUrl: string, publicUrl: string): string | null {
  let url: URL;
  let base: URL;
  try {
    url = new URL(fileUrl);
    base = new URL(publicUrl);
  } catch {
    return null;
  }
  if (url.origin !== base.origin) return null;
  const prefix = base.pathname.replace(/\/+$/, '');
  if (!url.pathname.startsWith(`${prefix}/`)) return null;
  const key = decodeURIComponent(url.pathname.slice(prefix.length + 1));
  return key || null;
}

export function publicUrlForKey(key: string, publicUrl: string): string {
  return `${publicUrl}/${key.split('/').map(encodeURIComponent).join('/')}`;
}
