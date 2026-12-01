import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FileUploadBatch,
  deleteFile,
  IMMUTABLE_CACHE_CONTROL,
} from '../services/uploadFile.js';

// The SDK calls these with `new`, so they must be regular functions.
const storage = vi.hoisted(() => {
  const send = vi.fn();
  function S3Client() {
    return { send };
  }
  function PutObjectCommand(input: object) {
    return { command: 'put', input };
  }
  function DeleteObjectCommand(input: object) {
    return { command: 'delete', input };
  }
  return { send, S3Client, PutObjectCommand, DeleteObjectCommand };
});
vi.mock('@aws-sdk/client-s3', () => ({
  S3Client: storage.S3Client,
  PutObjectCommand: storage.PutObjectCommand,
  DeleteObjectCommand: storage.DeleteObjectCommand,
}));

vi.stubEnv('R2_ACCOUNT_ID', 'account');
vi.stubEnv('R2_ACCESS_KEY_ID', 'key');
vi.stubEnv('R2_SECRET_ACCESS_KEY', 'secret');
vi.stubEnv('R2_BUCKET', 'bucket');
vi.stubEnv('R2_PUBLIC_URL', 'https://cdn.example.test/');

const file = {
  fieldname: 'avatar',
  originalname: 'avatar.png',
  mimetype: 'image/png',
  size: 2,
  buffer: Buffer.from('ab'),
} as Express.Multer.File;
const oldUrl = 'https://cdn.example.test/avatars/old';

type Command = { command: string; input: Record<string, unknown> };
const sentCommands = (name: 'put' | 'delete') =>
  storage.send.mock.calls
    .map(([command]) => command as Command)
    .filter((command) => command.command === name)
    .map((command) => command.input);

beforeEach(() => {
  vi.clearAllMocks();
  storage.send.mockResolvedValue({});
});

describe('R2 uploads', () => {
  it('stores the file with its type and immutable caching and returns a public URL', async () => {
    const batch = new FileUploadBatch();
    const uploaded = await batch.upload(file);
    const [put] = sentCommands('put');
    expect(put).toMatchObject({
      Bucket: 'bucket',
      ContentType: 'image/png',
      CacheControl: IMMUTABLE_CACHE_CONTROL,
    });
    expect(put.Key).toMatch(/^avatars\/avatar-\d+-[0-9a-f-]{36}$/);
    expect(uploaded.downloadURL).toBe(`https://cdn.example.test/${put.Key}`);
  });

  it('skips URLs outside the bucket domain', async () => {
    await deleteFile('https://firebasestorage.googleapis.com/v0/b/x/o/avatars%2Fa');
    await deleteFile('https://i.imgur.com/a.png');
    expect(storage.send).not.toHaveBeenCalled();
  });
});

describe('file replacement ordering', () => {
  it('keeps the old file if the upload fails', async () => {
    storage.send.mockRejectedValue(new Error('network failure'));
    const batch = new FileUploadBatch();
    await expect(batch.upload(file, oldUrl)).rejects.toThrow();
    await batch.rollback();
    expect(sentCommands('delete')).toEqual([]);
  });

  it('removes only the new file if persistence fails', async () => {
    const batch = new FileUploadBatch();
    await batch.upload(file, oldUrl);
    const [put] = sentCommands('put');
    expect(sentCommands('delete')).toEqual([]);
    await batch.rollback();
    expect(sentCommands('delete')).toEqual([
      { Bucket: 'bucket', Key: put.Key },
    ]);
  });

  it('removes the old file after persistence and retains the committed file', async () => {
    const batch = new FileUploadBatch();
    await batch.upload(file, oldUrl);
    await batch.commit();
    await batch.rollback();
    expect(sentCommands('delete')).toEqual([
      { Bucket: 'bucket', Key: 'avatars/old' },
    ]);
  });
});
