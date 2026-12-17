import { detectImageKind } from './image-type';

const bytes = (...b: number[]) => Buffer.from(b);

describe('detectImageKind (magic bytes)', () => {
  it('detects JPEG, PNG and WebP', () => {
    expect(detectImageKind(bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0))).toBe('jpg');
    expect(
      detectImageKind(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0)),
    ).toBe('png');
    expect(
      detectImageKind(
        Buffer.concat([
          Buffer.from('RIFF'),
          bytes(0x24, 0, 0, 0),
          Buffer.from('WEBPVP8 '),
        ]),
      ),
    ).toBe('webp');
  });

  it('rejects a renamed .exe, SVG, GIF, RIFF/WAV and tiny files', () => {
    expect(
      detectImageKind(Buffer.from('MZ\x90\x00\x03\x00\x00\x00')),
    ).toBeNull();
    expect(
      detectImageKind(
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      ),
    ).toBeNull();
    expect(detectImageKind(Buffer.from('GIF89a'))).toBeNull();
    expect(
      detectImageKind(
        Buffer.concat([
          Buffer.from('RIFF'),
          bytes(0, 0, 0, 0),
          Buffer.from('WAVE'),
        ]),
      ),
    ).toBeNull();
    expect(detectImageKind(bytes(0xff, 0xd8))).toBeNull();
    expect(detectImageKind(Buffer.alloc(0))).toBeNull();
  });
});
