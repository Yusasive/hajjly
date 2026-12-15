import { jpegWithExif, pngWithText } from '../../../test/fixtures/images';
import { sniffMime, stripMetadata } from './file-sanitiser';

describe('file sanitiser', () => {
  it('detects the real type from the first bytes', () => {
    expect(sniffMime(jpegWithExif())).toBe('image/jpeg');
    expect(sniffMime(pngWithText())).toBe('image/png');
    expect(sniffMime(Buffer.from('%PDF-1.7\n...'))).toBe('application/pdf');
    expect(sniffMime(Buffer.from('MZ\x90\x00 an exe', 'latin1'))).toBeNull();
    expect(sniffMime(Buffer.from('<html>'))).toBeNull();
  });

  it('removes EXIF and comments from JPEG but keeps the image data byte for byte', () => {
    const src = jpegWithExif();
    const { data, changed } = stripMetadata(src, 'image/jpeg');
    expect(changed).toBe(true);
    expect(data.toString('latin1')).not.toMatch(/GPS|iPhone|taken at home/);
    expect(data.toString('latin1')).toContain('JFIF');
    const scan = src.indexOf(Buffer.from([0xff, 0xda]));
    expect(data.subarray(data.indexOf(Buffer.from([0xff, 0xda])))).toEqual(src.subarray(scan));
  });

  it('removes text chunks from PNG', () => {
    const { data, changed } = stripMetadata(pngWithText(), 'image/png');
    expect(changed).toBe(true);
    expect(data.toString('latin1')).not.toContain('Ade Bello');
    expect(data.toString('latin1')).toContain('IDAT');
    expect(data.subarray(-8, -4).toString('latin1')).toBe('IEND');
  });

  it('leaves clean files and PDFs unchanged', () => {
    const clean = stripMetadata(stripMetadata(jpegWithExif(), 'image/jpeg').data, 'image/jpeg');
    expect(clean.changed).toBe(false);
    const pdf = Buffer.from('%PDF-1.7 /Author (x)');
    expect(stripMetadata(pdf, 'application/pdf')).toEqual({ data: pdf, changed: false });
  });

  it('rejects malformed images', () => {
    expect(() => stripMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff]), 'image/jpeg')).toThrow(/Malformed JPEG/);
    expect(() => stripMetadata(pngWithText().subarray(0, 30), 'image/png')).toThrow(/Malformed PNG/);
  });
});
