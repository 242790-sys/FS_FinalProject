import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { THEME_STORAGE_KEY, useTheme } from './theme';
import { ThemeProvider } from './ThemeProvider';

function Probe() {
  const { theme, setTheme, toggleTheme } = useTheme();
  return (
    <>
      <p>theme: {theme}</p>
      <button onClick={toggleTheme}>toggle</button>
      <button onClick={() => setTheme('dark')}>black</button>
    </>
  );
}

function renderProvider() {
  return render(
    <ThemeProvider>
      <Probe />
    </ThemeProvider>,
  );
}

describe('ThemeProvider', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.documentElement.removeAttribute('data-theme');
  });

  it('uses the black theme when nothing is saved, even if the system prefers light', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: query.includes('light'),
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        }) as unknown as MediaQueryList,
    );
    renderProvider();
    expect(screen.getByText('theme: dark')).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });

  it('restores a saved light theme', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'light');
    renderProvider();
    expect(screen.getByText('theme: light')).toBeInTheDocument();
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
  });

  it('ignores an unknown saved value and stays black', () => {
    localStorage.setItem(THEME_STORAGE_KEY, 'sepia');
    renderProvider();
    expect(screen.getByText('theme: dark')).toBeInTheDocument();
  });

  it('saves a manual choice so the next visit restores it', () => {
    const { unmount } = renderProvider();
    fireEvent.click(screen.getByText('toggle'));
    expect(screen.getByText('theme: light')).toBeInTheDocument();
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('light');
    unmount();

    renderProvider();
    expect(screen.getByText('theme: light')).toBeInTheDocument();

    fireEvent.click(screen.getByText('black'));
    expect(localStorage.getItem(THEME_STORAGE_KEY)).toBe('dark');
    expect(document.documentElement).toHaveAttribute('data-theme', 'dark');
  });
});
