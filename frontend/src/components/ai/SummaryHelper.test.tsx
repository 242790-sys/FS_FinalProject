import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as aiApi from '../../api/ai';
import { expectNoAxeViolations } from '../../test/axe';
import { httpError } from '../../test/fixtures';
import type { ArticleAiSummary } from '../../types';
import { SummaryHelper } from './SummaryHelper';

vi.mock('../../api/ai', () => ({ getArticleSummary: vi.fn(), summariseArticle: vi.fn() }));

const stored: ArticleAiSummary = {
  summary: 'The harbour plan passed.',
  keyPoints: ['It passed on Monday.', 'Work starts in May.'],
  model: 'openai/gpt-oss-120b',
  truncated: false,
  outdated: false,
  createdAt: '2026-12-20T10:00:00Z',
};

describe('SummaryHelper', () => {
  beforeEach(() => {
    vi.mocked(aiApi.getArticleSummary).mockReset().mockResolvedValue(null);
    vi.mocked(aiApi.summariseArticle).mockReset();
  });

  it('asks only after a click, says where the text goes, and focuses the result', async () => {
    let finish: (s: ArticleAiSummary) => void = () => undefined;
    vi.mocked(aiApi.summariseArticle).mockReturnValue(new Promise((r) => (finish = r)));
    const user = userEvent.setup();
    const { container } = render(<SummaryHelper articleId="a1" />);

    const button = await screen.findByRole('button', { name: 'Summarise story' });
    expect(screen.getByText(/sent to an outside AI service/)).toBeVisible();
    expect(aiApi.summariseArticle).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    await user.click(button);
    expect(screen.getByRole('button', { name: 'Summarising…' })).toBeDisabled();
    finish(stored);

    expect(await screen.findByText('The harbour plan passed.')).toBeVisible();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.getByText(/It can be wrong/)).toBeVisible();
    expect(container.querySelector('.summary-result')).toHaveFocus();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    await expectNoAxeViolations(container);
  });

  it('shows a stored summary without asking again or moving focus', async () => {
    vi.mocked(aiApi.getArticleSummary).mockResolvedValue({ ...stored, truncated: true });
    render(<SummaryHelper articleId="a1" />);
    expect(await screen.findByText('The harbour plan passed.')).toBeVisible();
    expect(screen.getByText(/only the first part/)).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  it('offers a new summary when the story has changed', async () => {
    vi.mocked(aiApi.getArticleSummary).mockResolvedValue({ ...stored, outdated: true });
    vi.mocked(aiApi.summariseArticle).mockResolvedValue({ ...stored, summary: 'New one.' });
    const user = userEvent.setup();
    render(<SummaryHelper articleId="a1" />);
    await user.click(await screen.findByRole('button', { name: 'Summarise again' }));
    expect(await screen.findByText('New one.')).toBeVisible();
  });

  it('shows the limit message and lets the editor try again', async () => {
    vi.mocked(aiApi.summariseArticle).mockRejectedValueOnce(
      httpError(429, 'AI_SUMMARY_LIMIT', 'You’ve used all your AI summaries for today.'),
    );
    vi.mocked(aiApi.summariseArticle).mockResolvedValueOnce(stored);
    const user = userEvent.setup();
    render(<SummaryHelper articleId="a1" />);
    await user.click(await screen.findByRole('button', { name: 'Summarise story' }));
    expect(await screen.findByText(/used all your AI summaries/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Summarise story' }));
    expect(await screen.findByText('The harbour plan passed.')).toBeVisible();
    expect(screen.queryByText(/used all your AI summaries/)).not.toBeInTheDocument();
  });

  it('still offers the button when the stored summary cannot be loaded', async () => {
    vi.mocked(aiApi.getArticleSummary).mockRejectedValue(httpError(500, 'INTERNAL_ERROR'));
    render(<SummaryHelper articleId="a1" />);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Summarise story' })).toBeEnabled(),
    );
  });
});
