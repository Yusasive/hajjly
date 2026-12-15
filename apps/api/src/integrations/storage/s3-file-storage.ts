import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  NoSuchKey,
  NotFound,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
} from '@aws-sdk/client-s3';
import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Bucket, FileStorage, StoredPart } from './file-storage';

/**
 * S3 adapter. Buckets enforce SSE-KMS by default (Terraform), so objects are
 * encrypted without per-request settings. Credentials come from the task role.
 */
export class S3FileStorage implements FileStorage {
  private readonly s3: S3Client;

  constructor(
    private readonly buckets: Record<Bucket, string>,
    opts: { region: string; endpoint?: string },
  ) {
    this.s3 = new S3Client({
      region: opts.region,
      endpoint: opts.endpoint,
      forcePathStyle: !!opts.endpoint,
      // Otherwise the SDK signs a CRC32 of an empty body into presigned part URLs and
      // S3 refuses the browser's PUT. File integrity is checked by SHA-256 on completion.
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async put(bucket: Bucket, key: string, body: Buffer, contentType: string): Promise<void> {
    await this.s3.send(new PutObjectCommand({ Bucket: this.buckets[bucket], Key: key, Body: body, ContentType: contentType }));
  }

  async get(bucket: Bucket, key: string): Promise<Buffer> {
    const res = await this.s3.send(new GetObjectCommand({ Bucket: this.buckets[bucket], Key: key }));
    return Buffer.from(await res.Body!.transformToByteArray());
  }

  async head(bucket: Bucket, key: string) {
    try {
      const res = await this.s3.send(new HeadObjectCommand({ Bucket: this.buckets[bucket], Key: key }));
      return { size: res.ContentLength ?? 0, contentType: res.ContentType };
    } catch (err) {
      if (err instanceof NotFound || err instanceof NoSuchKey || (err as { name?: string }).name === 'NotFound') return null;
      throw err;
    }
  }

  async delete(bucket: Bucket, key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.buckets[bucket], Key: key }));
  }

  presignGet(bucket: Bucket, key: string, ttlSeconds: number, downloadName?: string): Promise<string> {
    return getSignedUrl(
      this.s3,
      new GetObjectCommand({ Bucket: this.buckets[bucket], Key: key, ...(downloadName ? { ResponseContentDisposition: `attachment; filename="${downloadName}"` } : {}) }),
      { expiresIn: ttlSeconds },
    );
  }

  async presignPost(bucket: Bucket, key: string, opts: { contentType: string; maxBytes: number; ttlSeconds: number }) {
    const { url, fields } = await createPresignedPost(this.s3, {
      Bucket: this.buckets[bucket],
      Key: key,
      Conditions: [
        ['content-length-range', 1, opts.maxBytes],
        ['eq', '$Content-Type', opts.contentType],
      ],
      Fields: { 'Content-Type': opts.contentType },
      Expires: opts.ttlSeconds,
    });
    return { url, fields };
  }

  async createMultipart(bucket: Bucket, key: string, contentType: string): Promise<string> {
    const res = await this.s3.send(new CreateMultipartUploadCommand({ Bucket: this.buckets[bucket], Key: key, ContentType: contentType }));
    return res.UploadId!;
  }

  presignPart(bucket: Bucket, key: string, uploadId: string, partNumber: number, ttlSeconds: number): Promise<string> {
    return getSignedUrl(this.s3, new UploadPartCommand({ Bucket: this.buckets[bucket], Key: key, UploadId: uploadId, PartNumber: partNumber }), { expiresIn: ttlSeconds });
  }

  async listParts(bucket: Bucket, key: string, uploadId: string): Promise<StoredPart[]> {
    const res = await this.s3.send(new ListPartsCommand({ Bucket: this.buckets[bucket], Key: key, UploadId: uploadId }));
    return (res.Parts ?? []).map((p) => ({ partNumber: p.PartNumber!, size: p.Size ?? 0, etag: p.ETag! }));
  }

  async completeMultipart(bucket: Bucket, key: string, uploadId: string, parts: StoredPart[]): Promise<void> {
    await this.s3.send(
      new CompleteMultipartUploadCommand({
        Bucket: this.buckets[bucket],
        Key: key,
        UploadId: uploadId,
        MultipartUpload: { Parts: [...parts].sort((a, b) => a.partNumber - b.partNumber).map((p) => ({ PartNumber: p.partNumber, ETag: p.etag })) },
      }),
    );
  }

  async abortMultipart(bucket: Bucket, key: string, uploadId: string): Promise<void> {
    await this.s3.send(new AbortMultipartUploadCommand({ Bucket: this.buckets[bucket], Key: key, UploadId: uploadId }));
  }
}
