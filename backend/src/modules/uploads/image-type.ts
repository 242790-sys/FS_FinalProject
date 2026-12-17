export type ImageKind = 'jpg' | 'png' | 'webp';

export const IMAGE_MIME: Record<ImageKind, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(buf: Buffer, bytes: number[], offset = 0): boolean {
  if (buf.length < offset + bytes.length) return false;
  return bytes.every((b, i) => buf[offset + i] === b);
}

/**
 * Detects JPEG / PNG / WebP from the file's magic bytes. The extension and the
 * client's Content-Type are ignored. Anything else (SVG, EXE, GIF, …) returns null.
 */
export function detectImageKind(buf: Buffer): ImageKind | null {
  // JPEG: FF D8 FF
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'jpg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWith(buf, PNG_SIGNATURE)) return 'png';
  // WebP: "RIFF" <size> "WEBP"
  if (
    startsWith(buf, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return 'webp';
  }
  return null;
}
