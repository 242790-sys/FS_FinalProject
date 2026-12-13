import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as reviewsApi from '../../api/reviews';
import { httpError, makeArticle, page } from '../../test/fixtures';
import { makeUser, renderWithProviders } from '../../test/utils';
import PublishQueuePage, { ALREADY_PUBLISHED_MESSAGE } from './PublishQueuePage';

vi.mock('../../api/reviews', () => ({ getPublishQueue: vi.fn(), publishArticle: vi.fn() }));

const auth = { user: makeUser('EDITOR'), status: 'authenticated' as const };
const approved = makeArticle({
  id: 'ap-1',
  title: 'Ready to go',
  status: 'APPROVED',
  slug: null,
  publishedAt: null,
});

describe('PublishQueuePage', () => {
  beforeEach(() => {
    vi.mocked(reviewsApi.getPublishQueue).mockResolvedValue(page([approved]));
  });

  it('publishes after confirming and links to the live article', async () => {
    vi.mocked(reviewsApi.publishArticle).mockResolvedValue({
      ...approved,
      status: 'PUBLISHED',
      slug: 'ready-to-go',
    });
    const user = userEvent.setup();
    renderWithProviders(<PublishQueuePage />, { route: '/editor/publish', auth });

    expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Publish queue (1)');
    await user.click(screen.getByRole('button', { name: 'Publish Ready to go' }));
    const dialog = screen.getByRole('alertdialog', { name: 'Publish article?' });
    expect(dialog).toHaveTextContent('goes live for readers');
    expect(reviewsApi.publishArticle).not.toHaveBeenCalled();

    // Cancel does nothing.
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(reviewsApi.publishArticle).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Publish Ready to go' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Publish now' }),
    );
    expect(reviewsApi.publishArticle).toHaveBeenCalledWith('ap-1');
    expect(await screen.findByText('Published')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View article' })).toHaveAttribute(
      'href',
      '/article/ready-to-go',
    );
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await waitFor(() => expect(reviewsApi.getPublishQueue).toHaveBeenCalledTimes(2));
  });

  it('explains a 409 and refreshes the list', async () => {
    vi.mocked(reviewsApi.publishArticle).mockRejectedValue(httpError(409, 'INVALID_TRANSITION'));
    const user = userEvent.setup();
    renderWithProviders(<PublishQueuePage />, { route: '/editor/publish', auth });
    await user.click(await screen.findByRole('button', { name: 'Publish Ready to go' }));
    await user.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Publish now' }),
    );
    expect(
      await within(screen.getByRole('alertdialog')).findByText(ALREADY_PUBLISHED_MESSAGE),
    ).toBeInTheDocument();
    await waitFor(() => expect(reviewsApi.getPublishQueue).toHaveBeenCalledTimes(2));
  });

  it('shows the empty state', async () => {
    vi.mocked(reviewsApi.getPublishQueue).mockResolvedValue(page([]));
    renderWithProviders(<PublishQueuePage />, { route: '/editor/publish', auth });
    expect(await screen.findByText('Nothing waiting to be published.')).toBeInTheDocument();
  });
});
