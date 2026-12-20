import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as aiApi from '../../api/ai';
import * as articlesApi from '../../api/articles';
import * as reviewsApi from '../../api/reviews';
import { httpError, makeArticle, makeReview } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import ReviewWorkspacePage, {
  DECIDED_ELSEWHERE_MESSAGE,
  OWN_ARTICLE_MESSAGE,
} from './ReviewWorkspacePage';
import { expectNoAxeViolations } from '../../test/axe';

vi.mock('../../api/comments', () => ({
  listFeedback: vi.fn().mockResolvedValue([]),
  postFeedback: vi.fn(),
}));
vi.mock('../../api/articles', () => ({ getArticle: vi.fn() }));
vi.mock('../../api/ai', () => ({
  getLatestSuggestion: vi.fn(),
  getArticleSummary: vi.fn(),
  summariseArticle: vi.fn(),
}));
vi.mock('../../api/reviews', () => ({
  listReviews: vi.fn(),
  startReview: vi.fn(),
  reviewArticle: vi.fn(),
}));

const editor = makeUser('EDITOR', { id: 'editor-1' });
const auth = { user: editor, status: 'authenticated' as const };
const inReview = makeArticle({
  id: 'art-9',
  title: 'Quiet towns',
  status: 'UNDER_REVIEW',
  slug: null,
  publishedAt: null,
  submittedAt: '2026-12-10T10:00:00Z',
  bodyHtml: '<p>The body as readers will see it.</p>',
});

function renderWorkspace() {
  return renderWithProviders(
    <Routes>
      <Route path="/editor/review/:id" element={<ReviewWorkspacePage />} />
      <Route path="/editor/queue" element={<p>Queue page</p>} />
    </Routes>,
    { route: '/editor/review/art-9', auth, withRail: true },
  );
}

describe('ReviewWorkspacePage', () => {
  beforeEach(() => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue(inReview);
    vi.mocked(reviewsApi.listReviews).mockResolvedValue([
      makeReview({ feedback: 'Earlier round: add sources.' }),
    ]);
    vi.mocked(reviewsApi.startReview).mockResolvedValue();
    vi.mocked(aiApi.getLatestSuggestion).mockRejectedValue(httpError(404, 'NOT_FOUND'));
    vi.mocked(aiApi.getArticleSummary).mockResolvedValue(null);
  });

  it('offers the optional summary, and a failure leaves the decision buttons working', async () => {
    vi.mocked(aiApi.summariseArticle).mockRejectedValue(
      httpError(503, 'AI_SUMMARY_UNAVAILABLE', 'You can review the story as usual.'),
    );
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(await screen.findByRole('button', { name: 'Summarise story' }));
    expect(await screen.findByText(/You can review the story as usual/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeEnabled();
  });

  it('does not offer a summary for a draft', async () => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue({ ...inReview, status: 'DRAFT' });
    renderWorkspace();
    await screen.findByRole('heading', { level: 1, name: 'Quiet towns' });
    expect(aiApi.getArticleSummary).not.toHaveBeenCalled();
  });

  it('starts the review and shows the article, author, status and history', async () => {
    renderWorkspace();
    expect(await screen.findByRole('heading', { level: 1, name: 'Quiet towns' })).toBeVisible();
    expect(screen.getByText('The body as readers will see it.')).toBeInTheDocument();
    await waitFor(() => expect(reviewsApi.startReview).toHaveBeenCalledWith('art-9'));
    expect(reviewsApi.startReview).toHaveBeenCalledTimes(1);

    const rail = screen.getByRole('complementary', { name: 'Context' });
    expect(within(rail).getByRole('heading', { name: 'Author' })).toBeInTheDocument();
    expect(within(rail).getAllByText('In review').length).toBeGreaterThan(0);
    expect(within(rail).getByText('Version reviewed')).toBeInTheDocument();
    const history = await within(rail).findByRole('list', { name: 'Review history' });
    expect(history).toHaveTextContent('Earlier round: add sources.');
    await expectNoAxeViolations(document.body);
  });

  it('shows the version under review and links to the version history', async () => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue({ ...inReview, currentVersion: 4 });
    vi.mocked(reviewsApi.listReviews).mockResolvedValue([makeReview({ versionNumber: 2 })]);
    renderWorkspace();
    await screen.findByRole('heading', { level: 1, name: 'Quiet towns' });
    const rail = screen.getByRole('complementary', { name: 'Context' });
    expect(within(rail).getByText('Version 4')).toBeInTheDocument();
    expect(within(rail).getByRole('link', { name: 'View version history' })).toHaveAttribute(
      'href',
      '/write/art-9/versions',
    );
    const history = await within(rail).findByRole('list', { name: 'Review history' });
    expect(history).toHaveTextContent('Version 2');
  });

  it('sends approve & publish with publish: true and returns to the queue', async () => {
    vi.mocked(reviewsApi.reviewArticle).mockResolvedValue({
      ...inReview,
      status: 'PUBLISHED',
      slug: 'quiet-towns',
    });
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(await screen.findByRole('button', { name: 'Approve & publish' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Approve & publish' }),
    );
    expect(reviewsApi.reviewArticle).toHaveBeenCalledWith('art-9', {
      decision: 'APPROVED',
      publish: true,
    });
    expect(await screen.findByText('Queue page')).toBeInTheDocument();
    expect(screen.getByText('Approved and published')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View article' })).toHaveAttribute(
      'href',
      '/article/quiet-towns',
    );
  });

  it('explains a 409 (another editor decided first) and reloads the story', async () => {
    vi.mocked(reviewsApi.reviewArticle).mockRejectedValue(
      httpError(409, 'INVALID_TRANSITION', 'This article is approved.'),
    );
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(await screen.findByRole('button', { name: 'Approve' }));

    // The refetch finds the decision the other editor made.
    vi.mocked(articlesApi.getArticle).mockResolvedValue({ ...inReview, status: 'APPROVED' });
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Approve article' }),
    );

    expect(await screen.findByText(DECIDED_ELSEWHERE_MESSAGE)).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await waitFor(() => expect(articlesApi.getArticle).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(/already approved/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(screen.getByRole('link', { name: 'Go to the publish queue' })).toBeInTheDocument();
  });

  it('shows a clear message on 403 for your own story', async () => {
    vi.mocked(reviewsApi.reviewArticle).mockRejectedValue(
      httpError(403, 'CANNOT_REVIEW_OWN_ARTICLE'),
    );
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(await screen.findByRole('button', { name: 'Request changes' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText('Feedback for the writer'), 'Fix it.');
    await user.click(within(dialog).getByRole('button', { name: 'Request changes' }));
    expect(await screen.findByText(OWN_ARTICLE_MESSAGE)).toBeInTheDocument();
  });

  it("doesn't start a review or allow decisions when the story isn't in review", async () => {
    vi.mocked(articlesApi.getArticle).mockResolvedValue({
      ...inReview,
      status: 'PUBLISHED',
      slug: 'quiet-towns',
    });
    renderWorkspace();
    expect(await screen.findByText('This story is already published.')).toBeInTheDocument();
    for (const name of ['Approve', 'Approve & publish', 'Request changes', 'Reject']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(screen.getByRole('link', { name: 'View the live article' })).toHaveAttribute(
      'href',
      '/article/quiet-towns',
    );
    expect(reviewsApi.startReview).not.toHaveBeenCalled();
  });

  it('shows the stored AI suggestion as context only, with no actions', async () => {
    vi.mocked(aiApi.getLatestSuggestion).mockResolvedValue({
      id: 'sg-1',
      modelVersion: 'tfidf-lr-2026.12',
      category: { label: 'tech', categoryId: 'c-tech', name: 'Technology', confidence: 0.87 },
      alternatives: [],
      tags: ['machine-learning', 'healthcare'],
      lowConfidence: false,
    });
    renderWorkspace();
    await screen.findByRole('heading', { level: 1, name: 'Quiet towns' });
    const rail = screen.getByRole('complementary', { name: 'Context' });
    const section = await within(rail).findByRole('region', {
      name: 'AI suggestion (context only)',
    });
    expect(aiApi.getLatestSuggestion).toHaveBeenCalledWith('art-9');
    expect(section).toHaveTextContent(
      'AI suggested: Technology, 87% · tags machine-learning, healthcare',
    );
    expect(within(section).queryByRole('button')).not.toBeInTheDocument();
  });

  it('hides the AI section when the story has no suggestion', async () => {
    renderWorkspace();
    await screen.findByRole('heading', { level: 1, name: 'Quiet towns' });
    await waitFor(() => expect(aiApi.getLatestSuggestion).toHaveBeenCalled());
    const rail = screen.getByRole('complementary', { name: 'Context' });
    await within(rail).findByRole('list', { name: 'Review history' });
    expect(within(rail).queryByText(/AI suggest/)).not.toBeInTheDocument();
  });
});
