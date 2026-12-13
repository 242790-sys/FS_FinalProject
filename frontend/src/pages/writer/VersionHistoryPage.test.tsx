import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as articlesApi from '../../api/articles';
import * as versionsApi from '../../api/versions';
import { httpError, makeArticle } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import type { ArticleDetail, ArticleVersion, ArticleVersionSummary, UserDto } from '../../types';
import VersionHistoryPage, { RESTORE_LOCKED_MESSAGE } from './VersionHistoryPage';
import { expectNoAxeViolations } from '../../test/axe';

vi.mock('../../api/articles', () => ({ getArticle: vi.fn() }));
vi.mock('../../api/versions', () => ({
  listVersions: vi.fn(),
  getVersion: vi.fn(),
  restoreVersion: vi.fn(),
}));

const writer = makeUser('WRITER', { id: 'writer-1' });

const current = makeArticle({
  id: 'art-1',
  title: 'The slow river',
  excerpt: 'A walk upstream.',
  status: 'DRAFT',
  slug: null,
  publishedAt: null,
  currentVersion: 3,
  bodyHtml: '<p>We walked along the slow river.</p>',
});

const summaries: ArticleVersionSummary[] = [
  {
    versionNumber: 3,
    reason: 'RESTORE',
    restoredFrom: 1,
    statusAtSave: 'DRAFT',
    createdBy: { id: 'writer-1', name: 'Ada Writer' },
    createdAt: '2026-12-12T10:00:00Z',
    title: 'The slow river',
  },
  {
    versionNumber: 2,
    reason: 'SAVE',
    restoredFrom: null,
    statusAtSave: 'DRAFT',
    createdBy: { id: 'writer-1', name: 'Ada Writer' },
    createdAt: '2026-12-11T10:00:00Z',
    title: 'The fast river',
  },
  {
    versionNumber: 1,
    reason: 'CREATE',
    restoredFrom: null,
    statusAtSave: 'DRAFT',
    createdBy: { id: 'writer-1', name: 'Ada Writer' },
    createdAt: '2026-12-10T10:00:00Z',
    title: 'The slow river',
  },
];

function snapshot(n: number): ArticleVersion {
  const s = summaries.find((v) => v.versionNumber === n)!;
  return {
    ...s,
    excerpt: 'A walk upstream.',
    bodyHtml:
      n === 2 ? '<p>We ran along the fast river.</p>' : '<p>We walked along the slow river.</p>',
    category: { id: 'cat-1', name: 'Culture', slug: 'culture' },
    tagSlugs: ['reading'],
  };
}

function WhereAmI() {
  const location = useLocation();
  return <p data-testid="location">{location.pathname}</p>;
}

function renderPage(user: UserDto = writer, article: ArticleDetail = current) {
  vi.mocked(articlesApi.getArticle).mockResolvedValue(article);
  return renderWithProviders(
    <Routes>
      <Route path="/write/:id/versions" element={<VersionHistoryPage />} />
      <Route path="/write/:id" element={<WhereAmI />} />
      <Route path="/editor/review/:id" element={<WhereAmI />} />
    </Routes>,
    { route: '/write/art-1/versions', auth: { user, status: 'authenticated' }, withRail: true },
  );
}

async function pick(n: number) {
  const user = userEvent.setup();
  const list = await screen.findByRole('list', { name: 'Versions' });
  await user.click(within(list).getByRole('button', { name: new RegExp(`^v${n}\\b`) }));
  return user;
}

describe('VersionHistoryPage', () => {
  beforeEach(() => {
    vi.mocked(versionsApi.listVersions).mockResolvedValue(summaries);
    vi.mocked(versionsApi.getVersion).mockImplementation(async (_id, n) => snapshot(n));
  });

  it('lists versions with reason labels and marks the current one in text', async () => {
    renderPage();
    const list = await screen.findByRole('list', { name: 'Versions' });
    const buttons = within(list).getAllByRole('button');
    expect(buttons).toHaveLength(3);
    expect(buttons[0]).toHaveTextContent('v3');
    expect(buttons[0]).toHaveTextContent('Current');
    expect(buttons[0]).toHaveTextContent('Restored from v1');
    expect(buttons[0]).toHaveAttribute('aria-pressed', 'true');
    expect(buttons[1]).toHaveTextContent('Saved');
    expect(buttons[1]).not.toHaveTextContent('Current');
    expect(buttons[2]).toHaveTextContent('First saved');
    expect(
      await screen.findByText(
        'This is the current version. Pick an earlier one to compare or restore it.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore this version' })).not.toBeInTheDocument();
  });

  it('loads the snapshot of the version you select', async () => {
    renderPage();
    await pick(2);
    await waitFor(() => expect(versionsApi.getVersion).toHaveBeenCalledWith('art-1', 2));
    expect(await screen.findByRole('heading', { name: 'The fast river' })).toBeInTheDocument();
    expect(screen.getByText('We ran along the fast river.')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Versions' });
    expect(within(list).getByRole('button', { name: /^v2\b/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('compares with the current version, marking additions and removals in text', async () => {
    renderPage();
    const user = await pick(2);
    const toggle = await screen.findByRole('button', { name: 'Compare with current' });
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-pressed', 'true');

    const title = screen.getByRole('region', { name: 'Title' });
    const removed = title.querySelector('del')!;
    const added = title.querySelector('ins')!;
    expect(removed).toHaveTextContent('[removed: fast]');
    expect(added).toHaveTextContent('[added: slow]');

    const story = screen.getByRole('region', { name: 'Story' });
    expect(story).toHaveTextContent('[removed: ran]');
    expect(story).toHaveTextContent('[added: walked]');
    expect(screen.getByRole('region', { name: 'Excerpt' })).toHaveTextContent('No changes');
    await expectNoAxeViolations(document.body);
  });

  it('shows Restore to the author while the story is editable', async () => {
    renderPage();
    await pick(1);
    expect(await screen.findByRole('button', { name: 'Restore this version' })).toBeInTheDocument();
  });

  it('explains why the author can’t restore a locked story', async () => {
    renderPage(writer, { ...current, status: 'UNDER_REVIEW' });
    await pick(1);
    expect(
      await screen.findByText(/This story is in review, so it can't be changed/),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Restore this version' })).not.toBeInTheDocument();
  });

  it('lets editors read and compare, but not restore', async () => {
    renderPage(makeUser('EDITOR', { id: 'editor-1' }));
    await pick(1);
    expect(
      await screen.findByText('Only the author can restore a version of this story.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore this version' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Back to the review' })[0]).toHaveAttribute(
      'href',
      '/editor/review/art-1',
    );
  });

  it('lets admins restore', async () => {
    renderPage(makeUser('ADMIN', { id: 'admin-1' }), { ...current, status: 'UNDER_REVIEW' });
    await pick(1);
    expect(await screen.findByRole('button', { name: 'Restore this version' })).toBeInTheDocument();
  });

  it('restores after confirming, then returns to the editor', async () => {
    vi.mocked(versionsApi.restoreVersion).mockResolvedValue({ ...current, currentVersion: 4 });
    renderPage();
    const user = await pick(2);
    const restore = await screen.findByRole('button', { name: 'Restore this version' });
    await waitFor(() => expect(restore).toBeEnabled());
    await user.click(restore);
    const dialog = screen.getByRole('alertdialog', { name: 'Restore v2?' });
    expect(dialog).toHaveTextContent('Your current text will be kept as a version too.');
    expect(versionsApi.restoreVersion).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Restore v2' }));
    expect(versionsApi.restoreVersion).toHaveBeenCalledWith('art-1', 2);
    expect(await screen.findByTestId('location')).toHaveTextContent('/write/art-1');
    expect(screen.getByText("Restored v2. It's now v4.")).toBeInTheDocument();
  });

  it('explains a 409 ARTICLE_LOCKED and reloads the story', async () => {
    vi.mocked(versionsApi.restoreVersion).mockRejectedValue(
      httpError(409, 'ARTICLE_LOCKED', 'Article is locked'),
    );
    renderPage();
    const user = await pick(2);
    const restore = await screen.findByRole('button', { name: 'Restore this version' });
    await waitFor(() => expect(restore).toBeEnabled());
    vi.mocked(articlesApi.getArticle).mockResolvedValue({ ...current, status: 'UNDER_REVIEW' });
    await user.click(restore);
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Restore v2' }),
    );
    expect(await screen.findByText(RESTORE_LOCKED_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(await screen.findByText(/This story is in review/)).toBeInTheDocument();
    expect(screen.queryByTestId('location')).not.toBeInTheDocument();
  });

  it('moves between versions with the arrow keys', async () => {
    renderPage();
    const list = await screen.findByRole('list', { name: 'Versions' });
    const [first, second] = within(list).getAllByRole('button');
    first.focus();
    const user = userEvent.setup();
    await user.keyboard('{ArrowDown}');
    expect(second).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(second).toHaveAttribute('aria-pressed', 'true');
  });
});
