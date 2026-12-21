import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as articlesApi from '../../api/articles';
import * as reviewsApi from '../../api/reviews';
import { deferred, httpError, httpErrorWithDetails, makeArticle } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import type { ArticleDetail } from '../../types';
import ArticleEditorRoute from './ArticleEditorPage';
import { expectNoAxeViolations } from '../../test/axe';

vi.mock('../../api/articles', () => ({
  getArticle: vi.fn(),
  createArticle: vi.fn(),
  updateArticle: vi.fn(),
  uploadCover: vi.fn(),
}));
vi.mock('../../api/reviews', () => ({
  submitArticle: vi.fn(),
  listReviews: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../api/comments', () => ({
  listFeedback: vi.fn().mockResolvedValue([]),
  postFeedback: vi.fn(),
}));
vi.mock('../../api/categories', () => ({ listCategories: vi.fn().mockResolvedValue([]) }));
vi.mock('../../api/tags', () => ({ searchTags: vi.fn().mockResolvedValue([]) }));
// TipTap needs layout APIs jsdom lacks; a textarea stands in for the body editor.
vi.mock('../../components/editor/RichTextEditor', () => ({
  RichTextEditor: (props: {
    value: string;
    onChange: (v: string) => void;
    editable?: boolean;
    label?: string;
  }) => (
    <textarea
      aria-label={props.label ?? 'Story'}
      value={props.value}
      readOnly={props.editable === false}
      onChange={(e) => props.onChange(e.target.value)}
    />
  ),
}));

const writer = makeUser('WRITER', { id: 'writer-1' });
const auth = { user: writer, status: 'authenticated' as const };

function WhereAmI() {
  const location = useLocation();
  return <p data-testid="location">{`${location.pathname}${location.search}`}</p>;
}

function renderEditor(route = '/write', withRail = false) {
  return renderWithProviders(
    <Routes>
      <Route path="/write/:id?" element={<ArticleEditorRoute />} />
      <Route path="/me/stories" element={<WhereAmI />} />
    </Routes>,
    { route, auth, withRail },
  );
}

const draft = (o: Partial<ArticleDetail> = {}) =>
  makeArticle({ id: 'new-1', status: 'DRAFT', slug: null, publishedAt: null, ...o });

function saveState() {
  return screen.getByTestId('save-state');
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
  });
}

describe('ArticleEditorPage — save state and autosave', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
    });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('debounces autosave to 3 s after the last edit and moves through the save states', async () => {
    const create = deferred<ArticleDetail>();
    vi.mocked(articlesApi.createArticle).mockReturnValue(create.promise);
    renderEditor('/write');

    expect(saveState()).toHaveTextContent('New draft');
    const title = screen.getByLabelText('Title');

    fireEvent.change(title, { target: { value: 'First' } });
    expect(saveState()).toHaveTextContent('Unsaved changes');

    act(() => vi.advanceTimersByTime(2000));
    fireEvent.change(title, { target: { value: 'First title' } });
    act(() => vi.advanceTimersByTime(2999));
    expect(articlesApi.createArticle).not.toHaveBeenCalled();

    act(() => vi.advanceTimersByTime(1));
    expect(articlesApi.createArticle).toHaveBeenCalledTimes(1);
    expect(articlesApi.createArticle).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'First title', tags: [], categoryId: null }),
    );
    expect(saveState()).toHaveTextContent('Saving…');

    await act(async () => {
      create.resolve(draft({ title: 'First title' }));
      await create.promise;
    });
    await flush();
    expect(saveState()).toHaveTextContent('Saved · just now');

    // Later edits update the same draft instead of creating another one.
    vi.mocked(articlesApi.updateArticle).mockResolvedValue(draft({ title: 'First title!' }));
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'First title!' } });
    expect(saveState()).toHaveTextContent('Unsaved changes');
    act(() => vi.advanceTimersByTime(3000));
    await flush();
    expect(articlesApi.updateArticle).toHaveBeenCalledWith(
      'new-1',
      expect.objectContaining({ title: 'First title!' }),
    );
    expect(articlesApi.createArticle).toHaveBeenCalledTimes(1);
    await flush();
    expect(saveState()).toHaveTextContent('Saved · just now');

    // The label refreshes every 30 s.
    act(() => vi.advanceTimersByTime(150_000));
    expect(saveState()).toHaveTextContent('Saved · 2 min ago');
  });

  it("doesn't autosave without a title and asks for one on Save draft", async () => {
    renderEditor('/write');
    fireEvent.change(screen.getByLabelText('Excerpt'), { target: { value: 'Just an excerpt' } });
    expect(saveState()).toHaveTextContent('Add a title to save');
    act(() => vi.advanceTimersByTime(5000));
    expect(articlesApi.createArticle).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    expect(screen.getByText('Add a title before saving.')).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveFocus();
  });

  it('shows an error state when saving fails and keeps the changes', async () => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue(draft());
    vi.mocked(articlesApi.updateArticle).mockRejectedValue(httpError(500, 'X', ''));
    renderEditor('/write/new-1');
    await flush();
    await flush();

    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));
    await flush();
    await flush();
    expect(saveState()).toHaveTextContent("Couldn't save");
    expect(screen.getByRole('alert')).toHaveTextContent("Couldn't save your changes");
    expect(screen.getByLabelText('Title')).toHaveValue('Changed');
  });
});

describe('ArticleEditorPage — locked and cover', () => {
  it('has no axe violations on an editable draft', async () => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue(draft({ title: 'Draft for axe' }));
    renderEditor('/write/new-1');
    expect(await screen.findByDisplayValue('Draft for axe')).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('renders a locked article read-only with the status banner', async () => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue(
      draft({ status: 'UNDER_REVIEW', title: 'Under review story' }),
    );
    renderEditor('/write/new-1');

    expect(
      await screen.findByText("In review — you can't edit until an editor responds."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toBeDisabled();
    expect(screen.getByLabelText('Excerpt')).toBeDisabled();
    expect(screen.getByLabelText('Story')).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Save draft' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Add cover|Replace cover/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('save-state')).not.toBeInTheDocument();
  });

  it('keeps Version history unavailable until the first save', async () => {
    renderEditor('/write');
    expect(screen.getByRole('button', { name: 'Version history' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Submit for review' })).toBeEnabled();
  });

  it('saves unsaved changes, then opens Version history', async () => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue(draft({ title: 'Saved title' }));
    vi.mocked(articlesApi.updateArticle).mockResolvedValue(draft({ title: 'Edited title' }));
    const user = userEvent.setup();
    renderWithProviders(
      <Routes>
        <Route path="/write/:id?" element={<ArticleEditorRoute />} />
        <Route path="/write/:id/versions" element={<WhereAmI />} />
      </Routes>,
      { route: '/write/new-1', auth },
    );
    const title = await screen.findByLabelText('Title');
    await user.clear(title);
    await user.type(title, 'Edited title');
    await user.click(screen.getByRole('button', { name: 'Version history' }));
    expect(await screen.findByTestId('location')).toHaveTextContent('/write/new-1/versions');
    expect(articlesApi.updateArticle).toHaveBeenCalledWith(
      'new-1',
      expect.objectContaining({ title: 'Edited title' }),
    );
  });

  it('checks cover type and size on the client, and lets you remove a selected image', async () => {
    const createUrl = vi.fn(() => 'blob:preview');
    const revokeUrl = vi.fn();
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    const user = userEvent.setup({ applyAccept: false });
    renderEditor('/write');
    const input = screen.getByLabelText('Choose cover image');

    await user.upload(input, new File(['hello'], 'notes.txt', { type: 'text/plain' }));
    expect(screen.getByText('Use a JPG, PNG or WebP image.')).toBeInTheDocument();

    const big = new File(['x'], 'huge.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: 4.5 * 1024 * 1024 });
    await user.upload(input, big);
    expect(
      screen.getByText(/This image is 4\.5 MB\. Choose one that's 4 MB or smaller\./),
    ).toBeInTheDocument();
    expect(createUrl).not.toHaveBeenCalled();

    await user.upload(input, new File(['png'], 'ok.png', { type: 'image/png' }));
    expect(screen.queryByText(/4 MB or smaller/)).not.toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Selected cover image (not saved yet)' }),
    ).toHaveAttribute('src', 'blob:preview');
    expect(screen.getByTestId('save-state')).toHaveTextContent('Add a title to save');

    await user.click(screen.getByRole('button', { name: 'Remove selected image' }));
    expect(screen.queryByRole('img', { name: /Selected cover image/ })).not.toBeInTheDocument();
    expect(screen.getByTestId('save-state')).toHaveTextContent('New draft');
    expect(revokeUrl).toHaveBeenCalledWith('blob:preview');
  });
});

describe('ArticleEditorPage — submit for review', () => {
  beforeEach(() => {
    vi.mocked(reviewsApi.listReviews).mockResolvedValue([]);
  });

  it('shows the problem list from a 422 and focuses the first problem field', async () => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue(draft({ title: 'Short one' }));
    // Real server field names (DTO keys); the editor maps them to its own fields.
    const err = httpErrorWithDetails(422, 'ARTICLE_INCOMPLETE', [
      { field: 'categoryId', message: 'Add a category' },
      { field: 'bodyHtml', message: 'Body needs at least 200 words — currently 143' },
    ]);
    vi.mocked(reviewsApi.submitArticle).mockRejectedValue(err);
    const user = userEvent.setup();
    renderEditor('/write/new-1', true);

    await user.click(await screen.findByRole('button', { name: 'Submit for review' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Submit for review?' });
    expect(dialog).toHaveTextContent(/locked while it's in review/);
    await user.click(within(dialog).getByRole('button', { name: 'Submit for review' }));

    expect(reviewsApi.submitArticle).toHaveBeenCalledWith('new-1');
    // A saved, unchanged draft is submitted as is.
    expect(articlesApi.updateArticle).not.toHaveBeenCalled();
    const list = await screen.findByRole('alert', { name: /before you submit/ });
    const items = within(list).getAllByRole('listitem');
    // Ordered as the fields appear in the editor: body before category.
    expect(items[0]).toHaveTextContent('Body needs at least 200 words — currently 143');
    expect(items[1]).toHaveTextContent('Add a category');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Story')).toHaveFocus());

    // Each problem moves focus to its field.
    await user.click(within(list).getByRole('button', { name: 'Add a category' }));
    await waitFor(() => expect(screen.getByLabelText('Category')).toHaveFocus());
  });

  it('submits, shows a toast and goes to the In review tab', async () => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue(draft({ title: 'Ready story' }));
    vi.mocked(reviewsApi.submitArticle).mockResolvedValue(
      draft({ title: 'Ready story', status: 'UNDER_REVIEW' }),
    );
    const user = userEvent.setup();
    renderEditor('/write/new-1');

    await user.click(await screen.findByRole('button', { name: 'Submit for review' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Submit for review' }),
    );

    expect(await screen.findByTestId('location')).toHaveTextContent('/me/stories?tab=review');
    expect(screen.getByText('Submitted for review')).toBeInTheDocument();
  });

  it('saves unsaved changes before submitting', async () => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue(draft({ title: 'Old title' }));
    vi.mocked(articlesApi.updateArticle).mockResolvedValue(draft({ title: 'New title' }));
    vi.mocked(reviewsApi.submitArticle).mockResolvedValue(
      draft({ title: 'New title', status: 'UNDER_REVIEW' }),
    );
    const user = userEvent.setup();
    renderEditor('/write/new-1');
    const title = await screen.findByLabelText('Title');
    fireEvent.change(title, { target: { value: 'New title' } });

    await user.click(screen.getByRole('button', { name: 'Submit for review' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Submit for review' }),
    );
    expect(await screen.findByTestId('location')).toHaveTextContent('/me/stories?tab=review');
    expect(articlesApi.updateArticle).toHaveBeenCalledWith(
      'new-1',
      expect.objectContaining({ title: 'New title' }),
    );
    expect(vi.mocked(articlesApi.updateArticle).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(reviewsApi.submitArticle).mock.invocationCallOrder[0],
    );
  });

  it("shows the editor's latest feedback when changes were requested", async () => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue(
      draft({ status: 'CHANGES_REQUESTED', submittedAt: '2026-12-05T10:00:00Z' }),
    );
    vi.mocked(reviewsApi.listReviews).mockResolvedValue([
      {
        id: 'rv2',
        decision: 'CHANGES_REQUESTED',
        feedback: 'Tighten the intro and add a source.',
        reviewer: { id: 'editor-1', name: 'Eve Editor' },
        versionNumber: 2,
        createdAt: '2026-12-06T10:00:00Z',
      },
      {
        id: 'rv1',
        decision: 'CHANGES_REQUESTED',
        feedback: 'Needs a clearer title.',
        reviewer: { id: 'editor-2', name: 'Sam Editor' },
        versionNumber: 1,
        createdAt: '2026-12-04T10:00:00Z',
      },
    ]);
    renderEditor('/write/new-1', true);

    const section = await screen.findByRole('region', { name: "Editor's feedback" });
    expect(section.querySelector('blockquote')).toHaveTextContent(
      'Tighten the intro and add a source.',
    );
    expect(
      within(section).getByText("Read the editor's notes, make changes, then resubmit."),
    ).toBeInTheDocument();
    expect(section.querySelector('.feedback-meta')).toHaveTextContent(
      /Changes requested by Eve Editor/,
    );
    // Full history is collapsed by default.
    const details = within(section).getByText('Review history (2)').closest('details');
    expect(details).not.toHaveAttribute('open');
    // Nothing changed yet, so resubmitting waits for an edit.
    expect(screen.getByRole('button', { name: 'Submit for review' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});
