import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { FileStorage } from './file-storage';

/**
 * S3 adapter. Buckets enforce SSE-KMS by default (Terraform), so objects are
 * encrypted without per-request settings. Credentials come from the task role.
 */
export class S3FileStorage implements FileStorage {
  private readonly s3: S3Client;

  constructor(
    private readonly buckets: { receipts: string; documents: string },
    opts: { region: string; endpoint?: string },
  ) {
    this.s3 = new S3Client({ region: opts.region, endpoint: opts.endpoint, forcePathStyle: !!opts.endpoint });
  }

  async put(bucket: 'receipts' | 'documents', key: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3.send(new PutObjectCommand({ Bucket: this.buckets[bucket], Key: key, Body: body, ContentType: contentType }));
  }

  async get(bucket: 'receipts' | 'documents', key: string): Promise<Buffer> {
    const res = await this.s3.send(new GetObjectCommand({ Bucket: this.buckets[bucket], Key: key }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  presignGet(bucket: 'receipts' | 'documents', key: string, ttlSeconds: number, downloadName?: string): Promise<string> {
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({ Bucket: this.buckets[bucket], Key: key, ...(downloadName ? { ResponseContentDisposition: `attachment; filename="${downloadName}"` } : {}) }),
      { expiresIn: ttlSeconds },
    );
  }
}
