import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FirstVisitIntro,
  INTRO_FADE_MS,
  INTRO_HOLD_MS,
  INTRO_LOAD_TIMEOUT_MS,
  INTRO_PLAY_MS,
  INTRO_STORAGE_KEY,
} from './FirstVisitIntro';

// The GIF is fetched and shown from a blob URL; jsdom never loads images, so a test fires
// the image's load event itself.
const fetchMock = vi.fn();

function setReducedMotion(reduce: boolean) {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query: string) =>
      ({
        matches: reduce && query.includes('reduce'),
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
}

async function finishLoading() {
  const art = await vi.waitFor(() => {
    const image = screen.getByRole('img', { name: 'Sonder' });
    return image;
  });
  fireEvent.load(art);
  return art;
}

const intro = () => screen.queryByTestId('first-visit-intro');

describe('FirstVisitIntro', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(new Blob(['GIF89a'], { type: 'image/gif' })));
    vi.stubGlobal('fetch', fetchMock);
    URL.createObjectURL = vi.fn(() => 'blob:intro');
    URL.revokeObjectURL = vi.fn();
    setReducedMotion(false);
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.documentElement.style.overflow = '';
  });

  it('plays once on a first visit to the home page, then fades away', async () => {
    render(<FirstVisitIntro />);

    expect(intro()).toBeInTheDocument();
    expect(localStorage.getItem(INTRO_STORAGE_KEY)).toBe('1');
    expect(document.documentElement.style.overflow).toBe('hidden');

    const art = await finishLoading();
    expect(fetchMock).toHaveBeenCalledWith('/intro/sonder-feather-intro.gif', expect.anything());
    expect(art).toHaveAttribute('src', 'blob:intro');

    act(() => vi.advanceTimersByTime(INTRO_PLAY_MS + INTRO_HOLD_MS));
    expect(intro()).toHaveClass('is-leaving');
    expect(document.documentElement.style.overflow).toBe('');

    act(() => vi.advanceTimersByTime(INTRO_FADE_MS));
    expect(intro()).not.toBeInTheDocument();
  });

  it('fades the black screen if the animation fails to download', async () => {
    fetchMock.mockResolvedValue(new Response('', { status: 404 }));
    render(<FirstVisitIntro />);
    await vi.waitFor(() => expect(intro()).toHaveClass('is-leaving'));
  });

  it('does not play again once it has been seen (a refresh or a later visit)', () => {
    localStorage.setItem(INTRO_STORAGE_KEY, '1');
    render(<FirstVisitIntro />);
    expect(intro()).not.toBeInTheDocument();
  });

  it('is skipped, and remembered, when the visitor prefers reduced motion', () => {
    setReducedMotion(true);
    render(<FirstVisitIntro />);
    expect(intro()).not.toBeInTheDocument();
    expect(localStorage.getItem(INTRO_STORAGE_KEY)).toBe('1');
  });

  it('does not cover a page other than the home page', () => {
    window.history.replaceState(null, '', '/article/some-story');
    render(<FirstVisitIntro />);
    expect(intro()).not.toBeInTheDocument();
  });

  it('can be skipped with the button or the Escape key', async () => {
    const { unmount } = render(<FirstVisitIntro />);
    await finishLoading();
    fireEvent.click(screen.getByRole('button', { name: 'Skip intro' }));
    expect(intro()).toHaveClass('is-leaving');
    unmount();

    localStorage.clear();
    render(<FirstVisitIntro />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(intro()).toHaveClass('is-leaving');
  });

  it('fades the black screen if the animation is slow to arrive', () => {
    fetchMock.mockReturnValue(new Promise(() => {}));
    render(<FirstVisitIntro />);
    act(() => vi.advanceTimersByTime(INTRO_LOAD_TIMEOUT_MS));
    expect(intro()).toHaveClass('is-leaving');
    act(() => vi.advanceTimersByTime(INTRO_FADE_MS));
    expect(intro()).not.toBeInTheDocument();
  });
});
