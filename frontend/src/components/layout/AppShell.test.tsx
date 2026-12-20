import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { AppShell } from './AppShell';

function renderShell() {
  return renderWithProviders(
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/" element={<Link to="/story">Open story</Link>} />
        <Route path="/story" element={<input aria-label="Linked part" autoFocus />} />
      </Route>
    </Routes>,
  );
}

const nextFrames = () => new Promise((resolve) => setTimeout(resolve, 60));

describe('AppShell route changes', () => {
  const scrollTo = vi.fn();
  beforeEach(() => {
    scrollTo.mockReset();
    vi.stubGlobal('scrollTo', scrollTo);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it('starts a new page at the top', async () => {
    renderShell();
    await userEvent.click(screen.getByRole('link', { name: 'Open story' }));
    await waitFor(() => expect(scrollTo).toHaveBeenCalledWith({ top: 0 }));
  });

  it('keeps the position when a link to part of a page has already landed', async () => {
    renderShell();
    window.history.replaceState(null, '', '#comment-1');
    await userEvent.click(screen.getByRole('link', { name: 'Open story' }));
    expect(screen.getByRole('textbox', { name: 'Linked part' })).toHaveFocus();
    await nextFrames();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});
