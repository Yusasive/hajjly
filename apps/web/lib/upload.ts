import { MAX_DOCUMENT_BYTES, type TravellerDocumentsView, type UploadTarget } from '@hajjly/shared';
import { api, ApiClientError } from './api';

/**
 * Document upload for slow and patchy connections (TRD 8.1, AC4):
 * - the file goes straight to S3, never through our API
 * - files over 5 MB go in 5 MB parts; a failed part is retried on its own
 * - going offline pauses the upload until the browser is back online
 * - the document ID is remembered, so after a reload the same file picks up
 *   from the parts S3 already has
 */

export interface Progress {
  sentBytes: number;
  totalBytes: number;
  state: 'hashing' | 'uploading' | 'waiting-for-network' | 'checking';
}

const RETRIES = 5;
const memoryKey = (bookingId: string, type: string, f: File) => `hj_upload:${bookingId}:${type}:${f.name}:${f.size}:${f.lastModified}`;

export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function uploadDocument(bookingId: string, type: string, file: File, onProgress: (p: Progress) => void): Promise<TravellerDocumentsView> {
  const key = memoryKey(bookingId, type, file);
  let target: UploadTarget | undefined;

  const saved = safeStorage()?.getItem(key);
  if (saved) {
    target = await api<UploadTarget>(`/documents/${saved}/upload`).catch(() => undefined);
    if (!target) safeStorage()?.removeItem(key);
  }
  if (!target) {
    onProgress({ sentBytes: 0, totalBytes: file.size, state: 'hashing' });
    const sha256 = await sha256Hex(file);
    target = await api<UploadTarget>(`/bookings/${bookingId}/documents/upload-url`, {
      method: 'POST',
      body: { type, fileName: file.name, mimeType: file.type, sizeBytes: file.size, sha256 },
    });
    safeStorage()?.setItem(key, target.documentId);
  }

  await send(target, file, onProgress);
  onProgress({ sentBytes: file.size, totalBytes: file.size, state: 'checking' });
  try {
    const view = await complete(target.documentId);
    safeStorage()?.removeItem(key);
    return view;
  } catch (err) {
    // A part that S3 lost: ask which parts it has and send the rest once more.
    if (err instanceof ApiClientError && err.code === 'UPLOAD_INCOMPLETE' && target.method === 'MULTIPART') {
      const again = await api<UploadTarget>(`/documents/${target.documentId}/upload`);
      await send(again, file, onProgress);
      const view = await complete(target.documentId);
      safeStorage()?.removeItem(key);
      return view;
    }
    if (err instanceof ApiClientError && err.code === 'FILE_REJECTED') safeStorage()?.removeItem(key);
    throw err;
  }
}

/** A photo over the size limit, redrawn smaller. Still sharp enough to read a passport page. */
export async function shrinkPhoto(file: File): Promise<File> {
  const image = await createImageBitmap(file);
  const scale = Math.min(1, 3000 / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
  if (!blob || blob.size > MAX_DOCUMENT_BYTES) throw new Error('Still too big');
  return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg', lastModified: file.lastModified });
}

function complete(documentId: string) {
  return api<TravellerDocumentsView>(`/documents/${documentId}/complete`, { method: 'POST', body: {} });
}

async function send(target: UploadTarget, file: File, onProgress: (p: Progress) => void): Promise<void> {
  if (target.method === 'POST') {
    const form = new FormData();
    for (const [k, v] of Object.entries(target.fields)) form.append(k, v);
    form.append('file', file); // S3 requires the file to be the last field
    await withRetries(() => xhr('POST', target.url, form, (sent) => onProgress({ sentBytes: sent, totalBytes: file.size, state: 'uploading' })), onProgress, file.size);
    return;
  }
  let done = target.uploadedParts.reduce((sum, n) => sum + partLength(file.size, target.partSize, n), 0);
  for (const part of target.parts) {
    const start = (part.partNumber - 1) * target.partSize;
    const blob = file.slice(start, start + target.partSize);
    await withRetries(() => xhr('PUT', part.url, blob, (sent) => onProgress({ sentBytes: done + sent, totalBytes: file.size, state: 'uploading' })), onProgress, file.size, done);
    done += blob.size;
  }
}

const partLength = (size: number, partSize: number, n: number) => Math.max(0, Math.min(partSize, size - (n - 1) * partSize));

async function withRetries(run: () => Promise<void>, onProgress: (p: Progress) => void, total: number, sent = 0): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await run();
    } catch (err) {
      if (attempt >= RETRIES || err instanceof UploadRefused) throw err instanceof UploadRefused ? err : new Error('The upload keeps failing. Check your connection and try again; finished parts are kept.');
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        onProgress({ sentBytes: sent, totalBytes: total, state: 'waiting-for-network' });
        await new Promise<void>((resolve) => window.addEventListener('online', () => resolve(), { once: true }));
      } else {
        await new Promise((r) => setTimeout(r, 1000 * 2 ** (attempt - 1)));
      }
    }
  }
}

class UploadRefused extends Error {}

/** XHR rather than fetch: fetch cannot report upload progress. */
function xhr(method: 'POST' | 'PUT', url: string, body: FormData | Blob, onSent: (bytes: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const req = new XMLHttpRequest();
    req.open(method, url);
    req.upload.onprogress = (e) => onSent(e.loaded);
    req.onload = () => {
      if (req.status >= 200 && req.status < 300) resolve();
      // 4xx from S3: expired link or a file it will not take. Retrying the same request will not help.
      else if (req.status >= 400 && req.status < 500) reject(new UploadRefused('The upload link was refused. Please choose the file again.'));
      else reject(new Error(`Upload failed (${req.status})`));
    };
    req.onerror = () => reject(new Error('Network error'));
    req.ontimeout = () => reject(new Error('Timed out'));
    req.send(body);
  });
}

function safeStorage(): Storage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}
