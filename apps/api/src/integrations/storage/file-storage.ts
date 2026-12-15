/** File storage adapter (TRD 3.4). S3 in AWS, LocalStack locally, in-memory in tests. */
export interface FileStorage {
  put(bucket: 'receipts' | 'documents', key: string, body: Buffer, contentType: string): Promise<void>;
  get(bucket: 'receipts' | 'documents', key: string): Promise<Buffer>;
  /** Short-lived download link (TRD 8.2: 60 seconds). */
  presignGet(bucket: 'receipts' | 'documents', key: string, ttlSeconds: number, downloadName?: string): Promise<string>;
}

export const FILE_STORAGE = Symbol('FILE_STORAGE');
