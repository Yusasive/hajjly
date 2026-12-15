import type { DocumentMimeType } from '@hajjly/shared';

/**
 * The file's real type from its first bytes. The browser's declared type is
 * never trusted (TRD 8.1 step 5).
 */
export function sniffMime(buf: Buffer): DocumentMimeType | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}

/**
 * JPEG segments that can carry location, device or personal data:
 * APP1 (EXIF, XMP), APP12, APP13 (IPTC, Photoshop) and comments.
 * APP0 (JFIF), APP2 (ICC colour profile) and APP14 (Adobe colour transform)
 * are kept because some images do not decode correctly without them.
 */
const JPEG_DROP = new Set([0xe1, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xeb, 0xec, 0xed, 0xef, 0xfe]);

/** PNG chunks with metadata: EXIF, text and timestamps. */
const PNG_DROP = new Set(['eXIf', 'tEXt', 'iTXt', 'zTXt', 'tIME']);

export interface StripResult {
  data: Buffer;
  /** True when metadata was found and removed. */
  changed: boolean;
}

/**
 * Removes metadata from JPEG and PNG images without re-encoding them (TRD 8.1
 * step 6). PDFs are returned unchanged. Throws on a malformed image.
 */
export function stripMetadata(buf: Buffer, mime: DocumentMimeType): StripResult {
  if (mime === 'image/jpeg') return stripJpeg(buf);
  if (mime === 'image/png') return stripPng(buf);
  return { data: buf, changed: false };
}

function stripJpeg(buf: Buffer): StripResult {
  const out: Buffer[] = [buf.subarray(0, 2)]; // SOI
  let i = 2;
  let changed = false;
  while (i < buf.length) {
    if (buf[i] !== 0xff) throw new Error('Malformed JPEG: expected a marker');
    let marker = buf[i + 1]!;
    // Fill bytes: any number of 0xFF before a marker.
    let start = i;
    while (marker === 0xff) {
      i++;
      marker = buf[i + 1]!;
    }
    if (marker === 0xda || marker === 0xd9) {
      // Start of scan (or end of image): the rest is compressed data. Copy it as is.
      out.push(buf.subarray(start, buf.length));
      return { data: Buffer.concat(out), changed };
    }
    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      out.push(buf.subarray(start, i + 2));
      i += 2;
      continue;
    }
    if (i + 4 > buf.length) throw new Error('Malformed JPEG: truncated segment');
    const len = buf.readUInt16BE(i + 2);
    const end = i + 2 + len;
    if (len < 2 || end > buf.length) throw new Error('Malformed JPEG: bad segment length');
    if (JPEG_DROP.has(marker)) changed = true;
    else out.push(buf.subarray(start, end));
    i = end;
  }
  throw new Error('Malformed JPEG: no image data');
}

function stripPng(buf: Buffer): StripResult {
  const out: Buffer[] = [buf.subarray(0, 8)];
  let i = 8;
  let changed = false;
  while (i < buf.length) {
    if (i + 12 > buf.length) throw new Error('Malformed PNG: truncated chunk');
    const len = buf.readUInt32BE(i);
    const type = buf.subarray(i + 4, i + 8).toString('latin1');
    const end = i + 12 + len;
    if (end > buf.length) throw new Error('Malformed PNG: bad chunk length');
    if (PNG_DROP.has(type)) changed = true;
    else out.push(buf.subarray(i, end));
    i = end;
    if (type === 'IEND') return { data: Buffer.concat(out), changed };
  }
  throw new Error('Malformed PNG: no IEND chunk');
}
