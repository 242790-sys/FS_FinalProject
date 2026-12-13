import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { BarChart } from './BarChart';
import { LineChart } from './LineChart';
import { StatFigure, StatFigures } from './StatFigure';

describe('StatFigure', () => {
  function figure(value: number, previous: number | null | undefined) {
    renderWithProviders(
      <StatFigures>
        <StatFigure label="Views" value={value} comparison={{ previous, range: '30d' }} />
      </StatFigures>,
    );
    return screen.getByRole('term').parentElement as HTMLElement;
  }

  it('shows the number and a rise in words', () => {
    const el = figure(1120, 1000);
    expect(el).toHaveTextContent('Views');
    expect(el).toHaveTextContent('1,120');
    expect(el).toHaveTextContent('Up 12% vs previous 30 days');
  });

  it('shows a fall in words', () => {
    expect(figure(50, 100)).toHaveTextContent('Down 50% vs previous 30 days');
  });

  it('copes with no previous period', () => {
    expect(figure(3, null)).toHaveTextContent('No earlier data to compare');
  });

  it('copes with a zero previous period', () => {
    expect(figure(3, 0)).toHaveTextContent('Up from 0 in the previous 30 days');
  });
});

describe('chart table fallback', () => {
  it('LineChart carries every point in a table that "Show as table" reveals', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <LineChart
        data={[
          { date: '2026-03-04', value: 12 },
          { date: '2026-03-05', value: 1500 },
        ]}
        valueLabel="Views"
        label="Daily views"
      />,
    );
    expect(screen.getByRole('img', { name: 'Daily views' })).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Views by day' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(rows[1]).toHaveTextContent('March 4, 2026');
    expect(rows[1]).toHaveTextContent('12');
    expect(rows[2]).toHaveTextContent('1,500');

    const toggle = screen.getByRole('button', { name: 'Show as table' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(table.parentElement).toHaveClass('visually-hidden');
    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'Hide table' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(table.parentElement).not.toHaveClass('visually-hidden');
  });

  it('stacked BarChart names every series in the legend and the table', () => {
    renderWithProviders(
      <BarChart
        stacked
        data={[{ week: '2026-03-02', approved: 4, changesRequested: 2, rejected: 1 }]}
        series={[
          { key: 'approved', label: 'Approved', tone: 'accent' },
          { key: 'changesRequested', label: 'Changes requested', tone: 'neutral' },
          { key: 'rejected', label: 'Not accepted', tone: 'hatched' },
        ]}
        label="Decisions per week"
      />,
    );
    const legend = document.querySelector('figcaption') as HTMLElement;
    expect(legend).toHaveTextContent('ApprovedChanges requestedNot accepted');
    const table = screen.getByRole('table', { name: 'Decisions per week' });
    const headers = within(table)
      .getAllByRole('columnheader')
      .map((h) => h.textContent);
    expect(headers).toEqual(['Week', 'Approved', 'Changes requested', 'Not accepted']);
    expect(within(table).getAllByRole('row')[1]).toHaveTextContent('Week of Mar 2421');
  });

  it('a single-series BarChart has no legend', () => {
    renderWithProviders(
      <BarChart
        data={[{ week: '2026-03-02', comments: 7 }]}
        series={[{ key: 'comments', label: 'Comments', tone: 'accent' }]}
        label="Comments per week"
      />,
    );
    expect(document.querySelector('figcaption')).toBeNull();
  });
});
