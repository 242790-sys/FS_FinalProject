import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import './FirstVisitIntro.css';

export const INTRO_STORAGE_KEY = 'sonder-intro-seen';
export const INTRO_GIF_SRC = '/intro/sonder-feather-intro.gif';

// The GIF is 16 frames x 110 ms and plays once (its loop flag was removed), ending at rest.
export const INTRO_PLAY_MS = 1760;
// A short pause on the final frame before the screen fades.
export const INTRO_HOLD_MS = 450;
export const INTRO_FADE_MS = 900;
// If the GIF has not arrived by then, fade the black screen instead of waiting.
export const INTRO_LOAD_TIMEOUT_MS = 4000;

type Phase = 'loading' | 'playing' | 'leaving' | 'done';

/** First visit to the home page only; never with reduced motion or without storage. */
function shouldShowIntro(): boolean {
  try {
    if (window.location.pathname !== '/') return false;
    if (localStorage.getItem(INTRO_STORAGE_KEY)) return false;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      localStorage.setItem(INTRO_STORAGE_KEY, '1');
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Full-screen feather intro shown once, over the real home page, which loads underneath.
 * It is remembered as soon as it starts, so a refresh mid-intro goes straight to the page.
 */
export function FirstVisitIntro() {
  const [phase, setPhase] = useState<Phase>(() => (shouldShowIntro() ? 'loading' : 'done'));
  const [artUrl, setArtUrl] = useState<string | null>(null);
  const showing = phase === 'loading' || phase === 'playing';

  const leave = useCallback(() => {
    setPhase((current) => (current === 'loading' || current === 'playing' ? 'leaving' : current));
  }, []);

  // Remember the intro, then download the GIF and show it from a one-off blob URL. A fresh
  // URL means a fresh image, so the browser starts the animation on frame one when it is
  // first painted, not when it was preloaded or cached.
  useEffect(() => {
    if (phase !== 'loading') return;
    try {
      localStorage.setItem(INTRO_STORAGE_KEY, '1');
    } catch {
      /* storage blocked: the intro still plays once for this page load */
    }
    const controller = new AbortController();
    fetch(INTRO_GIF_SRC, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`Intro animation: ${response.status}`);
        return response.blob();
      })
      .then((blob) => setArtUrl(URL.createObjectURL(blob)))
      .catch(() => {
        if (!controller.signal.aborted) leave();
      });
    const timeout = window.setTimeout(leave, INTRO_LOAD_TIMEOUT_MS);
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [phase, leave]);

  useEffect(() => {
    if (!artUrl) return;
    return () => URL.revokeObjectURL(artUrl);
  }, [artUrl]);

  useEffect(() => {
    if (phase === 'playing') {
      const timer = window.setTimeout(leave, INTRO_PLAY_MS + INTRO_HOLD_MS);
      return () => window.clearTimeout(timer);
    }
    if (phase === 'leaving') {
      const timer = window.setTimeout(() => setPhase('done'), INTRO_FADE_MS);
      return () => window.clearTimeout(timer);
    }
  }, [phase, leave]);

  // While the intro is up the page underneath can't be scrolled, focused or clicked.
  useEffect(() => {
    if (!showing) return;
    const root = document.getElementById('root');
    const html = document.documentElement;
    const previousOverflow = html.style.overflow;
    root?.setAttribute('inert', '');
    html.style.overflow = 'hidden';
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') leave();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      root?.removeAttribute('inert');
      html.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [showing, leave]);

  if (phase === 'done') return null;

  return createPortal(
    <div
      className={phase === 'leaving' ? 'intro is-leaving' : 'intro'}
      style={{ '--intro-fade': `${INTRO_FADE_MS}ms` } as CSSProperties}
      data-testid="first-visit-intro"
    >
      {artUrl && (
        <img
          className="intro-art"
          src={artUrl}
          alt="Sonder"
          width={299}
          height={317}
          decoding="sync"
          onLoad={() => setPhase((current) => (current === 'loading' ? 'playing' : current))}
          onError={leave}
        />
      )}
      <button type="button" className="intro-skip" onClick={leave}>
        Skip intro
      </button>
    </div>,
    document.body,
  );
}
