import { useState } from 'react';
import { mediaUrl } from '../../lib/articles';
import './CoverImage.css';

interface CoverImageProps {
  src: string | null | undefined;
  /** Empty when the image is decorative next to the title it illustrates. */
  alt?: string;
  variant?: 'hero' | 'thumb' | 'preview';
  className?: string;
}

/** Article cover with a fixed aspect ratio; hides itself if the file can't load. */
export function CoverImage({ src, alt = '', variant = 'hero', className }: CoverImageProps) {
  const url = mediaUrl(src);
  const [failed, setFailed] = useState<string | null>(null);
  if (!url || failed === url) return null;
  return (
    <img
      className={['cover-image', `cover-${variant}`, className].filter(Boolean).join(' ')}
      src={url}
      alt={alt}
      loading={variant === 'thumb' ? 'lazy' : undefined}
      decoding="async"
      onError={() => setFailed(url)}
    />
  );
}
