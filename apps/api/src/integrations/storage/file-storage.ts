/** File storage adapter (TRD 3.4). S3 in AWS, LocalStack locally, in-memory in tests. */
export type Bucket = 'receipts' | 'documents';

export interface StoredPart {
  partNumber: number;
  size: number;
  etag: string;
}

export interface FileStorage {
  put(bucket: Bucket, key: string, body: Buffer, contentType: string): Promise<void>;
  get(bucket: Bucket, key: string): Promise<Buffer>;
  /** Size and type of an object, or null if it does not exist. */
  head(bucket: Bucket, key: string): Promise<{ size: number; contentType: string | undefined } | null>;
  delete(bucket: Bucket, key: string): Promise<void>;
  /** Short-lived download link (TRD 8.2: 60 seconds). */
  presignGet(bucket: Bucket, key: string, ttlSeconds: number, downloadName?: string): Promise<string>;
  /** Browser upload with size and type enforced by S3 (TRD 8.1 step 3). */
  presignPost(bucket: Bucket, key: string, opts: { contentType: string; maxBytes: number; ttlSeconds: number }): Promise<{ url: string; fields: Record<string, string> }>;

  // Multipart, for resumable uploads of larger files (TRD 8.1 step 4).
  createMultipart(bucket: Bucket, key: string, contentType: string): Promise<string>;
  presignPart(bucket: Bucket, key: string, uploadId: string, partNumber: number, ttlSeconds: number): Promise<string>;
  listParts(bucket: Bucket, key: string, uploadId: string): Promise<StoredPart[]>;
  completeMultipart(bucket: Bucket, key: string, uploadId: string, parts: StoredPart[]): Promise<void>;
  abortMultipart(bucket: Bucket, key: string, uploadId: string): Promise<void>;
}

export const FILE_STORAGE = Symbol('FILE_STORAGE');
