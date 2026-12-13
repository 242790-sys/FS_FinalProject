import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ArticleStatus } from '../../types';
import { FEEDBACK_REQUIRED_MESSAGE } from './FeedbackDialog';
import { OWN_ARTICLE_REASON, ReviewActions } from './ReviewActions';

function setup(status: ArticleStatus = 'UNDER_REVIEW', isOwn = false) {
  const onDecide = vi.fn().mockResolvedValue(null);
  render(
    <ReviewActions status={status} isOwn={isOwn} articleTitle="Quiet towns" onDecide={onDecide} />,
  );
  return { onDecide, user: userEvent.setup() };
}

const ACTIONS = ['Approve', 'Approve & publish', 'Request changes', 'Reject'];

describe('ReviewActions', () => {
  it('shows four distinct actions while the story is in review', () => {
    setup();
    const bar = screen.getByRole('region', { name: 'Review decision' });
    for (const name of ACTIONS) {
      expect(within(bar).getByRole('button', { name })).toBeEnabled();
    }
  });

  it('requires feedback before requesting changes', async () => {
    const { onDecide, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Request changes' }));
    const dialog = screen.getByRole('dialog', { name: 'Request changes?' });
    const field = within(dialog).getByLabelText('Feedback for the writer');
    expect(field).toHaveFocus();

    await user.click(within(dialog).getByRole('button', { name: 'Request changes' }));
    expect(onDecide).not.toHaveBeenCalled();
    expect(within(dialog).getByText(FEEDBACK_REQUIRED_MESSAGE)).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveFocus();

    // Whitespace doesn't count.
    await user.type(field, '   ');
    await user.click(within(dialog).getByRole('button', { name: 'Request changes' }));
    expect(onDecide).not.toHaveBeenCalled();

    await user.clear(field);
    await user.type(field, 'Shorten the intro.');
    expect(within(dialog).queryByText(FEEDBACK_REQUIRED_MESSAGE)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Request changes' }));
    expect(onDecide).toHaveBeenCalledWith({
      decision: 'CHANGES_REQUESTED',
      feedback: 'Shorten the intro.',
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it("requires feedback to reject and says it can't be undone", async () => {
    const { onDecide, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Reject' }));
    const dialog = screen.getByRole('dialog', { name: 'Reject article?' });
    expect(dialog).toHaveTextContent("This can't be undone.");

    await user.click(within(dialog).getByRole('button', { name: 'Reject article' }));
    expect(onDecide).not.toHaveBeenCalled();
    expect(within(dialog).getByText(FEEDBACK_REQUIRED_MESSAGE)).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText('Feedback for the writer'), 'Off topic.');
    await user.click(within(dialog).getByRole('button', { name: 'Reject article' }));
    expect(onDecide).toHaveBeenCalledWith({ decision: 'REJECTED', feedback: 'Off topic.' });
  });

  it('approve & publish confirms first and sends publish: true', async () => {
    const { onDecide, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Approve & publish' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Approve and publish?' });
    expect(onDecide).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Approve & publish' }));
    expect(onDecide).toHaveBeenCalledWith({ decision: 'APPROVED', publish: true });
  });

  it('approve alone does not publish', async () => {
    const { onDecide, user } = setup();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    await user.click(
      within(screen.getByRole('alertdialog', { name: 'Approve article?' })).getByRole('button', {
        name: 'Approve article',
      }),
    );
    expect(onDecide).toHaveBeenCalledWith({ decision: 'APPROVED' });
  });

  it('keeps the dialog open with the message when the decision fails', async () => {
    const onDecide = vi.fn().mockResolvedValue("Couldn't save your decision.");
    render(<ReviewActions status="UNDER_REVIEW" articleTitle="T" onDecide={onDecide} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = screen.getByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: 'Approve article' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent("Couldn't save your decision.");
  });

  it.each<[ArticleStatus, RegExp]>([
    ['APPROVED', /already approved/],
    ['PUBLISHED', /already published/],
    ['REJECTED', /wasn't accepted/],
    ['CHANGES_REQUESTED', /after the writer resubmits/],
    ['DRAFT', /draft/],
  ])('disables every action for %s and explains why', (status, reason) => {
    setup(status);
    const explanation = screen.getByText(reason);
    for (const name of ACTIONS) {
      const button = screen.getByRole('button', { name });
      expect(button).toBeDisabled();
      expect(button).toHaveAccessibleDescription(explanation.textContent!);
    }
  });

  it("disables actions on the editor's own story", () => {
    setup('UNDER_REVIEW', true);
    expect(screen.getByText(OWN_ARTICLE_REASON)).toBeInTheDocument();
    for (const name of ACTIONS) expect(screen.getByRole('button', { name })).toBeDisabled();
  });
});
