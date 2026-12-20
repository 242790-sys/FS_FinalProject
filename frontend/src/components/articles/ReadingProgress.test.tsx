import { act, fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readingProgress } from '../../lib/readingProgress';
import { ReadingProgress } from './ReadingProgress';

describe('readingProgress', () => {
  // Body 2,000 px tall; 800 px window with a 64 px top bar, so 1,264 px of scrolling.
  const at = (top: number) => readingProgress(top, 2000, 64, 800);

  it('is 0 until the body reaches the top bar', () => {
    expect(at(500)).toBe(0);
    expect(at(64)).toBe(0);
  });

  it('grows in step with the body', () => {
    expect(at(64 - 632)).toBeCloseTo(0.5);
  });

  it('is 1 when the last line is on screen and stays there through the comments', () => {
    expect(at(800 - 2000)).toBe(1);
    expect(at(-5000)).toBe(1);
  });

  it('is null when the whole body fits on screen', () => {
    expect(readingProgress(300, 500, 64, 800)).toBeNull();
    expect(readingProgress(300, 736, 64, 800)).toBeNull();
  });
});

describe('ReadingProgress', () => {
  let top = 300;
  let height = 2000;
  let frames: FrameRequestCallback[] = [];

  function Story() {
    const ref = useRef<HTMLDivElement>(null);
    return (
      <>
        <ReadingProgress bodyRef={ref} />
        <div ref={ref} data-testid="body" />
        <section>Comments</section>
      </>
    );
  }
  const bar = (root: HTMLElement) => root.querySelector<HTMLElement>('.reading-progress')!;
  const value = (root: HTMLElement) => Number(bar(root).style.getPropertyValue('--progress'));
  const flush = () => act(() => frames.splice(0).forEach((cb) => cb(0)));

  beforeEach(() => {
    top = 300;
    height = 2000;
    frames = [];
    vi.stubGlobal('innerHeight', 800);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    // Only the story body has a size: measuring anything else would give 0.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      return (this.dataset.testid === 'body' ? { top, height } : { top: 0, height: 0 }) as DOMRect;
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('follows the body on scroll, once per frame, and stops at the end', () => {
    const { container } = render(<Story />);
    expect(bar(container)).toBeVisible();
    expect(value(container)).toBe(0);

    top = -600;
    fireEvent.scroll(window);
    fireEvent.scroll(window);
    fireEvent.scroll(window);
    expect(frames).toHaveLength(1);
    flush();
    expect(value(container)).toBeCloseTo(0.5);

    top = -4000;
    fireEvent.scroll(window);
    flush();
    expect(value(container)).toBe(1);
  });

  it('is hidden for short stories and appears if the window gets smaller', () => {
    height = 500;
    const { container } = render(<Story />);
    expect(bar(container)).not.toBeVisible();
    vi.stubGlobal('innerHeight', 400);
    fireEvent(window, new Event('resize'));
    flush();
    expect(bar(container)).toBeVisible();
  });

  it('is hidden from assistive tech and stops listening when it unmounts', () => {
    const { container, unmount } = render(<Story />);
    expect(bar(container)).toHaveAttribute('aria-hidden', 'true');
    unmount();
    fireEvent.scroll(window);
    expect(frames).toHaveLength(0);
  });
});
