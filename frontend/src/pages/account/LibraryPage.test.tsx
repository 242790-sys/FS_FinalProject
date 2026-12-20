import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as bookmarksApi from '../../api/bookmarks';
import { expectNoAxeViolations } from '../../test/axe';
import { httpError, makeArticle, page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import LibraryPage from './LibraryPage';

vi.mock('../../api/bookmarks', () => ({
  listBookmarks: vi.fn(),
  saveArticle: vi.fn(() => Promise.resolve()),
  unsaveArticle: vi.fn(() => Promise.resolve()),
}));

const list = vi.mocked(bookmarksApi.listBookmarks);

function renderLibrary(route = '/library') {
  return renderWithProviders(<LibraryPage />, {
    route,
    auth: { user: makeUser('READER'), status: 'authenticated' },
  });
}

describe('LibraryPage', () => {
  beforeEach(() => {
    list.mockReset();
  });

  it('lists saved stories with links', async () => {
    list.mockResolvedValue(
      page([makeArticle(), makeArticle({ id: 'art-2', title: 'On trains', slug: 'on-trains' })]),
    );
    renderLibrary();
    expect(await screen.findByRole('link', { name: 'On trains' })).toHaveAttribute(
      'href',
      '/article/on-trains',
    );
    expect(screen.getAllByRole('button', { name: /^Saved: / })).toHaveLength(2);
    expect(list).toHaveBeenCalledWith({ page: 1, limit: 10 });
    await expectNoAxeViolations(document.body);
  });

  it('explains how to save when the list is empty', async () => {
    list.mockResolvedValue(page([], 1, 0));
    renderLibrary();
    expect(await screen.findByText(/No saved stories yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Find a story' })).toHaveAttribute('href', '/');
  });

  it('keeps a removed story on screen so it can be saved again', async () => {
    const user = userEvent.setup();
    list.mockResolvedValue(page([makeArticle({ title: 'On trains' })]));
    renderLibrary();
    await user.click(await screen.findByRole('button', { name: 'Saved: On trains' }));
    expect(bookmarksApi.unsaveArticle).toHaveBeenCalledWith('art-1');
    await user.click(await screen.findByRole('button', { name: 'Save: On trains' }));
    expect(bookmarksApi.saveArticle).toHaveBeenCalledWith('art-1');
  });

  it('pages through the list', async () => {
    const user = userEvent.setup();
    list.mockImplementation(({ page: p = 1 }) =>
      Promise.resolve(page([makeArticle({ title: `Story on page ${p}` })], p, 2)),
    );
    renderLibrary();
    await screen.findByRole('link', { name: 'Story on page 1' });
    await user.click(screen.getByRole('button', { name: /next/i }));
    expect(await screen.findByRole('link', { name: 'Story on page 2' })).toBeInTheDocument();
  });

  it('goes back to the last page when the requested one no longer exists', async () => {
    list.mockImplementation(({ page: p = 1 }) =>
      Promise.resolve(p > 1 ? page([], p, 1) : page([makeArticle()], 1, 1)),
    );
    renderLibrary('/library?page=3');
    expect(await screen.findByRole('link', { name: 'Learning to read slowly' })).toBeVisible();
    expect(list).toHaveBeenLastCalledWith({ page: 1, limit: 10 });
  });

  it('offers a retry when loading fails', async () => {
    const user = userEvent.setup();
    list.mockRejectedValueOnce(httpError(500, 'X', '')).mockResolvedValue(page([makeArticle()]));
    renderLibrary();
    await user.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByRole('link', { name: 'Learning to read slowly' }),
    ).toBeInTheDocument();
  });
});
