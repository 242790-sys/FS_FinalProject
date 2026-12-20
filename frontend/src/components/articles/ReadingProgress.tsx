import { useEffect, useRef, type RefObject } from 'react';
import { readingProgress } from '../../lib/readingProgress';
import './ReadingProgress.css';

/**
 * Thin reading-progress line under the top bar (docs/07 §4.1). Render it as a direct child of
 * the main column so it spans that column. It writes to the DOM at most once per frame instead
 * of re-rendering the page on scroll. Hidden from assistive tech, which reports position itself.
 */
export function ReadingProgress({ bodyRef }: { bodyRef: RefObject<HTMLElement | null> }) {
  const trackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const track = trackRef.current;
    const body = bodyRef.current;
    if (!track || !body) return;
    let frame = 0;

    const update = () => {
      frame = 0;
      const rect = body.getBoundingClientRect();
      const topOffset = parseFloat(getComputedStyle(track).top) || 0;
      const value = readingProgress(rect.top, rect.height, topOffset, window.innerHeight);
      track.hidden = value === null;
      track.style.setProperty('--progress', String(value ?? 0));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    // Lazy images change the height of the body after the first paint.
    const observer = new ResizeObserver(schedule);
    observer.observe(body);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      observer.disconnect();
    };
  }, [bodyRef]);

  return <div ref={trackRef} className="reading-progress" aria-hidden="true" hidden />;
}
