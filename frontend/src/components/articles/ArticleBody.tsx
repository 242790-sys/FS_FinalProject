import { useMemo, type Ref } from 'react';
import './ArticleBody.css';

/** Images inside the story body load only when scrolled near (the cover above stays eager). */
function lazyImages(html: string): string {
  return html.replace(/<img(?![^>]*\bloading=)/gi, '<img loading="lazy" decoding="async"');
}

/**
 * Renders article HTML. The API sanitises `bodyHtml` on write (docs/08), and the
 * editor preview only renders TipTap's own schema-limited output.
 */
export function ArticleBody({
  html,
  className,
  ref,
}: {
  html: string;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  const lazyHtml = useMemo(() => lazyImages(html), [html]);
  return (
    <div
      ref={ref}
      className={['article-body', className].filter(Boolean).join(' ')}
      // Server-sanitised HTML (see comment above).
      dangerouslySetInnerHTML={{ __html: lazyHtml }}
    />
  );
}
