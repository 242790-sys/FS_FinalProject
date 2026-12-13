import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { makeReview } from '../../test/fixtures';
import { ReviewTimeline } from './ReviewTimeline';

describe('ReviewTimeline', () => {
  it('lists each decision as text with reviewer, date, version and feedback', () => {
    render(
      <ReviewTimeline
        reviews={[
          makeReview({ id: 'a', decision: 'APPROVED', feedback: null, versionNumber: 3 }),
          makeReview({ id: 'b', decision: 'CHANGES_REQUESTED', versionNumber: 2 }),
          makeReview({
            id: 'c',
            decision: 'REJECTED',
            feedback: 'Off topic.',
            reviewer: { id: 'e2', name: 'Sam Editor' },
          }),
        ]}
      />,
    );
    const list = screen.getByRole('list', { name: 'Review history' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(3);

    // Decisions are written out, not shown by colour or icon alone.
    expect(items[0]).toHaveTextContent('Approved');
    expect(items[0]).toHaveTextContent('Version 3');
    expect(items[0]).toHaveTextContent('No written feedback.');
    expect(items[1]).toHaveTextContent('Changes requested');
    expect(items[1]).toHaveTextContent('Add a source for the second claim.');
    expect(items[2]).toHaveTextContent('Not accepted');
    expect(items[2]).toHaveTextContent('by Sam Editor');
    expect(items[2]).toHaveTextContent('Off topic.');

    // Icons are decorative; the text carries the meaning.
    items.forEach((li) =>
      li
        .querySelectorAll('svg')
        .forEach((svg) => expect(svg).toHaveAttribute('aria-hidden', 'true')),
    );
    expect(within(items[0]).getByText(/2026/).closest('time')).toHaveAttribute(
      'dateTime',
      '2026-12-06T10:00:00Z',
    );
  });

  it('says when there are no reviews yet', () => {
    render(<ReviewTimeline reviews={[]} />);
    expect(screen.getByText('No reviews yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });
});
