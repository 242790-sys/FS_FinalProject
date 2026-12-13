import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as categoriesApi from '../../api/categories';
import * as searchApi from '../../api/search';
import * as usersApi from '../../api/users';
import { httpError, makeArticle } from '../../test/fixtures';
import { renderWithProviders } from '../../test/utils';
import type { SearchFacets, SearchResult, SearchResults } from '../../types';
import { SearchPage } from './SearchPage';
import { expectNoAxeViolations } from '../../test/axe';

vi.mock('../../api/search', () => ({
  searchArticles: vi.fn(),
  getSearchFacets: vi.fn(),
  searchAuthors: vi.fn(),
}));
vi.mock('../../api/categories', () => ({ listCategories: vi.fn() }));
vi.mock('../../api/users', () => ({ getUserProfile: vi.fn() }));

const FACETS: SearchFacets = {
  categories: [
    { slug: 'tech', name: 'Technology', count: 12 },
    { slug: 'culture', name: 'Culture', count: 3 },
  ],
  tags: [
    { slug: 'ml', name: 'Machine learning', count: 7 },
    { slug: 'data', name: 'Data', count: 4 },
  ],
  authors: [{ id: 'u1', name: 'Ada Writer', count: 5 }],
};

function results(data: SearchResult[], meta: Partial<SearchResults['meta']> = {}): SearchResults {
  return {
    data,
    meta: { page: 1, limit: 10, total: data.length, totalPages: 1, ...meta },
  };
}

function Where() {
  const l = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <p data-testid="where">{l.search}</p>
      <button type="button" onClick={() => navigate(-1)}>
        History back
      </button>
    </>
  );
}

function renderPage(route = '/search') {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/search" element={<SearchPage />} />
      </Routes>
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </>,
    { route, withRail: true },
  );
}

const where = () => new URLSearchParams(screen.getByTestId('where').textContent ?? '');

function setMobile(mobile: boolean) {
  window.matchMedia = ((query: string) => ({
    matches: mobile && query.includes('max-width: 767px'),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

const originalMatchMedia = window.matchMedia;

describe('SearchPage', () => {
  beforeEach(() => {
    window.scrollTo = vi.fn();
    vi.mocked(searchApi.searchArticles)
      .mockReset()
      .mockResolvedValue(
        results(
          [
            makeArticle({
              id: 'a1',
              title: 'Teaching machines',
              headline: 'How «AI» learns',
            } as never),
          ],
          {
            total: 134,
            totalPages: 14,
          },
        ),
      );
    vi.mocked(searchApi.getSearchFacets).mockReset().mockResolvedValue(FACETS);
    vi.mocked(searchApi.searchAuthors).mockReset().mockResolvedValue([]);
    vi.mocked(categoriesApi.listCategories).mockReset().mockResolvedValue([]);
    vi.mocked(usersApi.getUserProfile).mockReset().mockRejectedValue(httpError(404));
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
    vi.useRealTimers();
  });

  it('reads the filters from the URL and searches with them', async () => {
    renderPage(
      '/search?q=ai&category=tech&tags=ml,data&tagMode=all&author=u1&from=2026-01-01&to=2026-02-01&sort=popular&page=2',
    );
    expect(
      await screen.findByRole('heading', { name: '134 results for “ai”' }),
    ).toBeInTheDocument();
    expect(searchApi.searchArticles).toHaveBeenCalledWith(
      {
        q: 'ai',
        category: 'tech',
        tags: ['ml', 'data'],
        tagMode: 'all',
        author: 'u1',
        from: '2026-01-01',
        to: '2026-02-01',
        sort: 'popular',
        page: 2,
        limit: 10,
      },
      expect.any(AbortSignal),
    );
    expect(screen.getByRole('searchbox', { name: 'Search stories' })).toHaveValue('ai');
    await waitFor(() => expect(screen.getByLabelText('Category')).toHaveValue('tech'));
    expect(screen.getByLabelText('Sort by')).toHaveValue('popular');
    expect(screen.getByLabelText('From')).toHaveValue('2026-01-01');
    expect(screen.getByRole('button', { name: /^Machine learning/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('checkbox', { name: /Match all tags/ })).toBeChecked();
    expect(
      await screen.findByRole('button', { name: 'Remove author filter: Ada Writer' }),
    ).toBeInTheDocument();
    await expectNoAxeViolations(document.body);
  });

  it('writes filter changes to the URL and follows back/forward', async () => {
    const user = userEvent.setup();
    renderPage('/search?q=ai&page=3');
    await screen.findByRole('heading', { name: /results for/ });
    await screen.findByRole('option', { name: 'Technology (12)' });

    await user.selectOptions(screen.getByLabelText('Category'), 'tech');
    expect(where().get('category')).toBe('tech');
    expect(where().get('page')).toBeNull();

    await user.click(screen.getByRole('button', { name: /^Data/ }));
    expect(where().get('tags')).toBe('data');

    await user.selectOptions(screen.getByLabelText('Sort by'), 'newest');
    expect(where().get('sort')).toBe('newest');

    fireEvent.click(screen.getByRole('button', { name: 'History back' }));
    expect(screen.getByLabelText('Sort by')).toHaveValue('relevance');
    expect(screen.getByRole('button', { name: /^Data/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'History back' }));
    expect(screen.getByRole('button', { name: /^Data/ })).toHaveAttribute('aria-pressed', 'false');
    await waitFor(() =>
      expect(searchApi.searchArticles).toHaveBeenLastCalledWith(
        expect.objectContaining({ category: 'tech', tags: [] }),
        expect.any(AbortSignal),
      ),
    );
  });

  it('debounces typing and aborts the stale request', async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    vi.mocked(searchApi.searchArticles).mockImplementation((_q, signal) => {
      signals.push(signal!);
      return new Promise(() => {});
    });
    renderPage('/search?q=a');
    // The first load runs at once.
    expect(searchApi.searchArticles).toHaveBeenCalledTimes(1);

    const input = screen.getByRole('searchbox', { name: 'Search stories' });
    fireEvent.change(input, { target: { value: 'ai' } });
    expect(signals[0].aborted).toBe(true);
    fireEvent.change(input, { target: { value: 'ai n' } });
    act(() => vi.advanceTimersByTime(299));
    expect(searchApi.searchArticles).toHaveBeenCalledTimes(1);

    act(() => vi.advanceTimersByTime(1));
    expect(searchApi.searchArticles).toHaveBeenCalledTimes(2);
    expect(vi.mocked(searchApi.searchArticles).mock.calls[1][0]).toMatchObject({ q: 'ai n' });
    expect(screen.getByTestId('where')).toHaveTextContent('q=ai+n');

    // A filter change while that request is in flight cancels it and runs at once.
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'newest' } });
    expect(signals[1].aborted).toBe(true);
    expect(searchApi.searchArticles).toHaveBeenCalledTimes(3);
  });

  it('offers Relevance only when there is a query', async () => {
    const { unmount } = renderPage('/search?q=ai');
    await screen.findByRole('heading', { name: /results for/ });
    const sort = screen.getByLabelText('Sort by');
    expect(sort).toHaveValue('relevance');
    expect(within(sort).getByRole('option', { name: 'Relevance (default)' })).toBeInTheDocument();
    unmount();

    renderPage('/search?sort=relevance');
    await screen.findByRole('heading', { name: '134 results' });
    const sort2 = screen.getByLabelText('Sort by');
    expect(sort2).toHaveValue('newest');
    expect(within(sort2).queryByRole('option', { name: /Relevance/ })).toBeNull();
  });

  it('shows a message for a backwards date range and does not search', async () => {
    renderPage('/search?from=2026-03-01&to=2026-02-01');
    expect(await screen.findByRole('heading', { name: 'Check the dates' })).toBeInTheDocument();
    expect(screen.getAllByText(/"From" date is after the "To" date/).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('To')).toHaveAttribute('aria-invalid', 'true');
    expect(searchApi.searchArticles).not.toHaveBeenCalled();
  });

  it('explains a server INVALID_DATE_RANGE and retries other errors', async () => {
    const user = userEvent.setup();
    vi.mocked(searchApi.searchArticles).mockRejectedValueOnce(
      httpError(400, 'INVALID_DATE_RANGE', 'from must be before to'),
    );
    renderPage('/search?from=2026-01-01');
    expect(await screen.findByRole('alert')).toHaveTextContent(/"From" date is after/);

    vi.mocked(searchApi.searchArticles).mockRejectedValueOnce(httpError(500, 'X', ''));
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't load results");
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: '134 results' })).toBeInTheDocument();
  });

  it('renders the highlighted headline as text with <mark>', async () => {
    vi.mocked(searchApi.searchArticles).mockResolvedValue(
      results([makeArticle({ headline: '<script>x</script> about «AI»' } as never)]),
    );
    renderPage('/search?q=ai');
    const mark = await screen.findByText('AI', { selector: 'mark' });
    expect(mark.closest('p')).toHaveTextContent('<script>x</script> about AI');
    expect(document.querySelector('.search-results script')).toBeNull();
  });

  it('picks an author from the autocomplete', async () => {
    const user = userEvent.setup();
    vi.mocked(searchApi.searchAuthors).mockResolvedValue([
      { id: 'u9', name: 'Grace Hopper', avatarUrl: null, publishedCount: 2 },
    ]);
    renderPage('/search?q=ai');
    await screen.findByRole('heading', { name: /results for/ });
    await user.type(screen.getByRole('combobox', { name: 'Author' }), 'gra');
    const option = await screen.findByRole('option', { name: /Grace Hopper/ });
    expect(option).toHaveTextContent('2 stories');
    expect(searchApi.searchAuthors).toHaveBeenLastCalledWith('gra', expect.any(AbortSignal));
    await user.click(option);
    expect(where().get('author')).toBe('u9');
    expect(
      screen.getByRole('button', { name: 'Remove author filter: Grace Hopper' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove author filter: Grace Hopper' }));
    expect(where().get('author')).toBeNull();
  });

  it('clears filters but keeps the query; rail lists and removes filters', async () => {
    const user = userEvent.setup();
    renderPage('/search?q=ai&category=tech&tags=ml');
    const rail = screen.getByRole('complementary', { name: 'Context' });
    expect(await within(rail).findByText('Category: Technology')).toBeInTheDocument();
    await user.click(
      within(rail).getByRole('button', { name: 'Remove filter Tag: Machine learning' }),
    );
    expect(where().get('tags')).toBeNull();
    expect(where().get('category')).toBe('tech');

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(where().toString()).toBe('q=ai');
    expect(within(rail).getByText(/No filters/)).toBeInTheDocument();
  });

  it('shows an empty state with suggestions', async () => {
    vi.mocked(searchApi.searchArticles).mockResolvedValue(results([]));
    renderPage('/search?q=zzz&category=tech');
    expect(
      await screen.findByText('No stories match “zzz”. Check the spelling or remove a filter.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '0 results for “zzz”' })).toBeInTheDocument();
  });

  it('pagination updates the URL, scrolls up and focuses the results heading', async () => {
    const user = userEvent.setup();
    renderPage('/search?q=ai');
    await screen.findByRole('heading', { name: /results for/ });
    await user.click(screen.getByRole('button', { name: 'Page 2' }));
    expect(where().get('page')).toBe('2');
    expect(window.scrollTo).toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 2, name: /results for|Searching/ })).toHaveFocus();
    await waitFor(() =>
      expect(searchApi.searchArticles).toHaveBeenLastCalledWith(
        expect.objectContaining({ page: 2 }),
        expect.any(AbortSignal),
      ),
    );
  });

  it('"/" focuses the search field', async () => {
    renderPage('/search');
    await screen.findByRole('heading', { name: '134 results' });
    fireEvent.keyDown(document.body, { key: '/' });
    expect(screen.getByRole('searchbox', { name: 'Search stories' })).toHaveFocus();
  });

  it('on mobile, filters sit behind a "Filters (n)" button', async () => {
    setMobile(true);
    const user = userEvent.setup();
    renderPage('/search?q=ai&category=tech&tags=ml');
    await screen.findByRole('heading', { name: /results for/ });
    expect(screen.queryByLabelText('Category')).toBeNull();
    const button = screen.getByRole('button', { name: 'Filters (2)' });
    await user.click(button);
    const dialog = screen.getByRole('dialog', { name: 'Filters' });
    expect(within(dialog).getByLabelText('Category')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(button).toHaveFocus();
  });
});
