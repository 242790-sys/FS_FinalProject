import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ArticleStatus } from '../../types';
import { StatusBadge } from './StatusBadge';

describe('StatusBadge', () => {
  it.each<[ArticleStatus, string, boolean]>([
    ['DRAFT', 'Draft', false],
    ['UNDER_REVIEW', 'In review', false],
    ['CHANGES_REQUESTED', 'Changes requested', false],
    ['APPROVED', 'Approved', true],
    ['PUBLISHED', 'Published', true],
    ['REJECTED', 'Not accepted', false],
  ])('%s shows "%s" as text with an icon', (status, label, positive) => {
    const { container } = render(<StatusBadge status={status} />);
    const badge = container.querySelector('.status-badge');
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(badge?.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(badge?.classList.contains('is-positive')).toBe(positive);
  });
});
