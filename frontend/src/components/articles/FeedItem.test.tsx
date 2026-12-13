import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { makeArticle } from '../../test/fixtures';
import { renderWithProviders } from '../../test/utils';
import { FeedItem } from './FeedItem';

describe('FeedItem', () => {
  it('shows author line, then a linked title and the excerpt', () => {
    renderWithProviders(<FeedItem article={makeArticle()} />);
    const item = screen.getByRole('article', { name: 'Learning to read slowly' });
    expect(within(item).getByRole('link', { name: 'Ada Writer' })).toHaveAttribute(
      'href',
      '/author/writer-1',
    );
    const heading = within(item).getByRole('heading', { level: 2 });
    expect(within(heading).getByRole('link')).toHaveAttribute(
      'href',
      '/article/learning-to-read-slowly',
    );
    expect(item).toHaveTextContent('Why the best stories reward a second pass.');
    expect(within(item).getByRole('link', { name: 'Culture' })).toHaveAttribute(
      'href',
      '/category/culture',
    );
    // Author line comes before the title in reading order.
    const text = item.textContent ?? '';
    expect(text.indexOf('Ada Writer')).toBeLessThan(text.indexOf('Learning to read slowly'));
  });

  it('labels reading time and counts for screen readers, with correct plurals', () => {
    renderWithProviders(<FeedItem article={makeArticle()} />);
    expect(screen.getByText('4 min read')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '120 views' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '1 like' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '3 comments' })).toBeInTheDocument();
  });

  it('shows a thumbnail only when there is a cover, hidden from assistive tech', () => {
    const { container, rerender } = renderWithProviders(<FeedItem article={makeArticle()} />);
    expect(container.querySelector('.feed-thumb')).toBeNull();
    rerender(<FeedItem article={makeArticle({ coverImageUrl: '/uploads/c.jpg' })} />);
    const thumb = container.querySelector('.feed-thumb');
    expect(thumb).toHaveAttribute('aria-hidden', 'true');
    expect(thumb?.querySelector('img')).toHaveAttribute('src', '/api/v1/uploads/c.jpg');
    expect(thumb?.querySelector('a')).toHaveAttribute('tabindex', '-1');
  });
});
