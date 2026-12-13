import { screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import * as aiApi from '../../api/ai';
import { makeUser, renderWithProviders } from '../../test/utils';
import AiMetricsPage from './AiMetricsPage';

vi.mock('../../api/ai', () => ({ getAiMetrics: vi.fn() }));

const auth = { user: makeUser('ADMIN'), status: 'authenticated' as const };

describe('AiMetricsPage', () => {
  it('shows the model, the three rates as text and a per-label table', async () => {
    vi.mocked(aiApi.getAiMetrics).mockResolvedValue({
      modelVersion: 'tfidf-lr-2026.12',
      suggestions: 42,
      categoryAcceptanceRate: 0.714,
      tagAcceptanceRate: 0.35,
      agreementRate: null,
      byLabel: [
        { label: 'tech', suggested: 20, accepted: 15, agreed: 17 },
        { label: 'business', suggested: 12, accepted: 6, agreed: 8 },
      ],
    });
    renderWithProviders(<AiMetricsPage />, { auth });

    expect(await screen.findByText('tfidf-lr-2026.12')).toBeInTheDocument();
    expect(screen.getByText('42')).toBeInTheDocument();
    expect(screen.getByText('ai-service/reports/evaluation.md')).toBeInTheDocument();

    const live = screen.getByRole('region', { name: 'Live acceptance' });
    expect(live).toHaveTextContent('Category acceptance71%');
    expect(live).toHaveTextContent('Tag acceptance35%');
    expect(live).toHaveTextContent('Agreement with final categoryNo data yet');

    // The chart has a text description and the table carries the same numbers.
    expect(screen.getByRole('img', { name: /Bar chart of how often each label/ })).toBeVisible();
    const table = screen.getByRole('table', { name: 'Suggestions per label' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('tech201517');
    expect(rows[2]).toHaveTextContent('business1268');
  });

  it('explains when there is no data yet', async () => {
    vi.mocked(aiApi.getAiMetrics).mockResolvedValue({
      modelVersion: null,
      suggestions: 0,
      categoryAcceptanceRate: null,
      tagAcceptanceRate: null,
      agreementRate: null,
      byLabel: [],
    });
    renderWithProviders(<AiMetricsPage />, { auth });
    expect(await screen.findByText('No suggestions made yet')).toBeInTheDocument();
    expect(screen.getByText(/No suggestions yet\. Numbers appear/)).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });
});
