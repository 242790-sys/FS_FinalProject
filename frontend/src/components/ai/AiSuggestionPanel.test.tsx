import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as aiApi from '../../api/ai';
import * as articlesApi from '../../api/articles';
import * as categoriesApi from '../../api/categories';
import { AI_UNAVAILABLE_MESSAGE, AI_UNMAPPED_MESSAGE } from '../../lib/ai';
import { httpError, makeArticle } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import type { AiSuggestion, ArticleDetail, ArticleInput, Category } from '../../types';
import ArticleEditorRoute from '../../pages/writer/ArticleEditorPage';

vi.mock('../../api/ai', () => ({
  suggestForArticle: vi.fn(),
  recordSuggestionUse: vi.fn(),
}));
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
vi.mock('../../api/categories', () => ({ listCategories: vi.fn() }));
vi.mock('../../api/tags', () => ({ searchTags: vi.fn().mockResolvedValue([]) }));
vi.mock('../../components/editor/RichTextEditor', () => ({
  RichTextEditor: (props: { value: string; onChange: (v: string) => void; label?: string }) => (
    <textarea
      aria-label={props.label ?? 'Story'}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
    />
  ),
}));

const writer = makeUser('WRITER', { id: 'writer-1' });
const auth = { user: writer, status: 'authenticated' as const };

const CATEGORIES: Category[] = [
  {
    id: 'c-tech',
    name: 'Technology',
    slug: 'technology',
    description: null,
    aiLabel: 'tech',
    articleCount: 0,
  },
  {
    id: 'c-biz',
    name: 'Business',
    slug: 'business',
    description: null,
    aiLabel: 'business',
    articleCount: 0,
  },
];

const words = (n: number) => `<p>${Array.from({ length: n }, (_, i) => `word${i}`).join(' ')}</p>`;

function draft(o: Partial<ArticleDetail> = {}) {
  return makeArticle({
    id: 'art-1',
    title: 'Machines that learn',
    status: 'DRAFT',
    slug: null,
    publishedAt: null,
    category: null,
    tags: [],
    bodyHtml: words(60),
    ...o,
  });
}

function suggestion(o: Partial<AiSuggestion> = {}): AiSuggestion {
  return {
    id: 'sg-1',
    modelVersion: 'tfidf-lr-2026.12',
    category: { label: 'tech', categoryId: 'c-tech', name: 'Technology', confidence: 0.87 },
    alternatives: [{ label: 'business', categoryId: 'c-biz', name: 'Business', confidence: 0.07 }],
    tags: ['machine-learning', 'healthcare'],
    related: [{ id: 'p-1', title: 'Robots in clinics', slug: 'robots-in-clinics', score: 0.41 }],
    lowConfidence: false,
    ...o,
  };
}

/** The saved story echoes what was sent, like the API does. */
function echoSave(id: string, input: ArticleInput) {
  const category = CATEGORIES.find((c) => c.id === input.categoryId) ?? null;
  return Promise.resolve(
    draft({
      id,
      title: input.title,
      bodyHtml: input.bodyHtml ?? '',
      category: category && { id: category.id, name: category.name, slug: category.slug },
      tags: (input.tags ?? []).map((t) => ({ id: t, name: t, slug: t })),
    }),
  );
}

function renderEditor(route = '/write/art-1') {
  return renderWithProviders(
    <Routes>
      <Route path="/write/:id?" element={<ArticleEditorRoute />} />
    </Routes>,
    { route, auth, withRail: true },
  );
}

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function rail() {
  return screen.getByRole('complementary', { name: 'Context' });
}

async function openPanel(route?: string) {
  renderEditor(route);
  const panel = await within(rail()).findByRole('region', { name: 'AI suggestions' });
  return panel;
}

describe('AiSuggestionPanel', () => {
  beforeEach(() => {
    vi.mocked(categoriesApi.listCategories).mockResolvedValue(CATEGORIES);
    vi.mocked(articlesApi.getArticle).mockResolvedValue(draft());
    vi.mocked(articlesApi.updateArticle).mockImplementation(echoSave);
    vi.mocked(articlesApi.createArticle).mockImplementation((input) => echoSave('new-1', input));
    vi.mocked(aiApi.suggestForArticle).mockResolvedValue(suggestion());
    vi.mocked(aiApi.recordSuggestionUse).mockResolvedValue();
  });

  it('stays disabled until there is a title and about 50 words, and says why', async () => {
    renderEditor('/write');
    const panel = await within(rail()).findByRole('region', { name: 'AI suggestions' });
    const button = within(panel).getByRole('button', { name: 'Suggest category & tags' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(
      'Add a title and at least 50 words to get suggestions. You have 0 so far.',
    );
    expect(
      within(panel).getByText('Suggestions are optional. Editors decide what gets published.'),
    ).toBeInTheDocument();

    type('Title', 'A title');
    type('Story', 'only a few words here');
    expect(button).toBeDisabled();
    expect(
      within(panel).getByText('Write at least 50 words to get suggestions. You have 5 so far.'),
    ).toBeInTheDocument();

    type('Story', `only a few words here ${'more '.repeat(45)}`);
    expect(button).toBeEnabled();
  });

  it('saves a new draft first, then asks for suggestions for it', async () => {
    const user = userEvent.setup();
    renderEditor('/write');
    const panel = await within(rail()).findByRole('region', { name: 'AI suggestions' });
    type('Title', 'Machines that learn');
    type('Story', 'word '.repeat(55));
    expect(within(panel).getByText('Your draft is saved first.')).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Suggest category & tags' }));
    await within(panel).findByText('Technology');
    expect(articlesApi.createArticle).toHaveBeenCalledTimes(1);
    expect(aiApi.suggestForArticle).toHaveBeenCalledWith('new-1');
    expect(vi.mocked(articlesApi.createArticle).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(aiApi.suggestForArticle).mock.invocationCallOrder[0],
    );
  });

  it('shows the result and applies nothing until the writer clicks Use', async () => {
    const user = userEvent.setup();
    const panel = await openPanel();
    await user.click(within(panel).getByRole('button', { name: 'Suggest category & tags' }));

    expect(await within(panel).findByText(/Suggested category:/)).toHaveTextContent(
      'Suggested category: Technology (87%)',
    );
    const select = screen.getByLabelText('Category') as HTMLSelectElement;
    expect(select.value).toBe('');
    expect(aiApi.suggestForArticle).toHaveBeenCalledWith('art-1');
    // Already saved and unchanged: no extra save before suggesting.
    expect(articlesApi.updateArticle).not.toHaveBeenCalled();

    await user.click(within(panel).getByRole('button', { name: 'Use Technology as the category' }));
    expect(select.value).toBe('c-tech');
    expect(within(panel).getByText('In use')).toBeInTheDocument();

    // Alternatives are small text buttons.
    await user.click(within(panel).getByRole('button', { name: 'Use Business (7%)' }));
    expect(select.value).toBe('c-biz');

    // Related stories open in a new tab so the draft stays put.
    expect(within(panel).getByRole('link', { name: /Robots in clinics/ })).toHaveAttribute(
      'href',
      '/article/robots-in-clinics',
    );

    await user.click(within(panel).getByRole('button', { name: 'Dismiss' }));
    expect(within(panel).queryByText(/Suggested category:/)).not.toBeInTheDocument();
    expect(within(panel).getByRole('button', { name: 'Suggest category & tags' })).toBeEnabled();
  });

  it('adds a suggested tag through the tag field and respects the 5-tag limit', async () => {
    const user = userEvent.setup();
    vi.mocked(articlesApi.getArticle).mockResolvedValue(
      draft({
        tags: ['a', 'b', 'c', 'd'].map((t) => ({ id: t, name: t, slug: t })),
      }),
    );
    vi.mocked(aiApi.suggestForArticle).mockResolvedValue(
      suggestion({ tags: ['machine-learning', 'healthcare', 'a'] }),
    );
    const panel = await openPanel();
    await user.click(within(panel).getByRole('button', { name: 'Suggest category & tags' }));
    await within(panel).findByRole('list', { name: 'Suggested tags' });

    // Already on the story: no add button.
    expect(within(panel).queryByRole('button', { name: 'Add tag a' })).not.toBeInTheDocument();
    expect(within(panel).getByText('(added)')).toBeInTheDocument();

    await user.click(within(panel).getByRole('button', { name: 'Add tag machine-learning' }));
    const added = screen.getByRole('list', { name: 'Added tags' });
    expect(within(added).getByText('machine-learning')).toBeInTheDocument();
    expect(within(added).getAllByRole('listitem')).toHaveLength(5);

    const healthcare = within(panel).getByRole('button', { name: 'Add tag healthcare' });
    expect(healthcare).toBeDisabled();
    expect(healthcare).toHaveAccessibleDescription(
      'You have 5 tags, the most a story can have. Remove one to add a suggested tag.',
    );
  });

  it('shows the low-confidence copy with the closest categories', async () => {
    const user = userEvent.setup();
    vi.mocked(aiApi.suggestForArticle).mockResolvedValue(
      suggestion({
        lowConfidence: true,
        category: { label: 'tech', categoryId: 'c-tech', name: 'Technology', confidence: 0.38 },
        alternatives: [
          { label: 'business', categoryId: 'c-biz', name: 'Business', confidence: 0.31 },
          { label: 'culture', categoryId: null, name: null, confidence: 0.2 },
        ],
      }),
    );
    const panel = await openPanel();
    await user.click(within(panel).getByRole('button', { name: 'Suggest category & tags' }));
    expect(await within(panel).findByText(/No confident suggestion/)).toHaveTextContent(
      'No confident suggestion. Closest: Technology (38%), Business (31%).',
    );
    expect(within(panel).queryByText(/Suggested category:/)).not.toBeInTheDocument();
  });

  it('shows a calm message when suggestions are unavailable', async () => {
    const user = userEvent.setup();
    vi.mocked(aiApi.suggestForArticle).mockRejectedValue(
      httpError(503, 'AI_UNAVAILABLE', 'AI service unavailable'),
    );
    const panel = await openPanel();
    await user.click(within(panel).getByRole('button', { name: 'Suggest category & tags' }));
    expect(await within(panel).findByText(AI_UNAVAILABLE_MESSAGE)).toBeInTheDocument();
    // Writing continues: the category can still be chosen by hand.
    expect(screen.getByLabelText('Category')).toBeEnabled();
  });

  it('shows an unmapped label but disables Use and explains why', async () => {
    const user = userEvent.setup();
    vi.mocked(aiApi.suggestForArticle).mockResolvedValue(
      suggestion({
        category: { label: 'science', categoryId: null, name: null, confidence: 0.8 },
        alternatives: [],
      }),
    );
    const panel = await openPanel();
    await user.click(within(panel).getByRole('button', { name: 'Suggest category & tags' }));
    expect(await within(panel).findByText(/Suggested category:/)).toHaveTextContent(
      'Suggested category: science (80%)',
    );
    const use = within(panel).getByRole('button', { name: 'Use science as the category' });
    expect(use).toBeDisabled();
    expect(use).toHaveAccessibleDescription(AI_UNMAPPED_MESSAGE);
  });

  it('records what the writer kept after the draft saves', async () => {
    const user = userEvent.setup();
    const panel = await openPanel();
    await user.click(within(panel).getByRole('button', { name: 'Suggest category & tags' }));
    await within(panel).findByText(/Suggested category:/);

    await user.click(within(panel).getByRole('button', { name: 'Use Technology as the category' }));
    await user.click(within(panel).getByRole('button', { name: 'Add tag machine-learning' }));
    expect(aiApi.recordSuggestionUse).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(aiApi.recordSuggestionUse).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    expect(aiApi.recordSuggestionUse).toHaveBeenCalledWith('sg-1', {
      acceptedCategory: true,
      acceptedTags: ['machine-learning'],
    });
  });

  it('keeps saving even when recording fails', async () => {
    const user = userEvent.setup();
    vi.mocked(aiApi.recordSuggestionUse).mockRejectedValue(httpError(500));
    const panel = await openPanel();
    await user.click(within(panel).getByRole('button', { name: 'Suggest category & tags' }));
    await within(panel).findByText(/Suggested category:/);
    await user.click(within(panel).getByRole('button', { name: 'Add tag healthcare' }));
    await user.click(screen.getByRole('button', { name: 'Save draft' }));
    await waitFor(() => expect(aiApi.recordSuggestionUse).toHaveBeenCalled(), { timeout: 3000 });
    expect(screen.getByTestId('save-state')).toHaveTextContent(/Saved/);
  });
});
