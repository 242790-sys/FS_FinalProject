import { useEffect, type RefObject } from 'react';

/** True when a key press belongs to a field or editor the person is typing in. */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return (
    el.isContentEditable ||
    el.tagName === 'INPUT' ||
    el.tagName === 'TEXTAREA' ||
    el.tagName === 'SELECT' ||
    !!el.closest('[contenteditable="true"], [role="textbox"]')
  );
}

/** "/" focuses `ref` (docs/07 §5) unless the person is typing somewhere else. */
export function useSlashShortcut(ref: RefObject<HTMLInputElement | null>, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return;
      if (isTypingTarget(e.target)) return;
      const input = ref.current;
      // Hidden fields (e.g. the top-bar field on mobile) can't take focus.
      if (!input || input.disabled) return;
      input.focus();
      // A field hidden with display:none (the top-bar field on mobile) does not take focus;
      // only swallow the "/" when focus actually moved.
      if (document.activeElement !== input) return;
      e.preventDefault();
      input.select();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [ref, enabled]);
}
