import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { makeUser, renderWithProviders } from '../../test/utils';
import type { Role } from '../../types';
import { LeftRail } from './LeftRail';

function labels(): string[] {
  const nav = screen.getByRole('navigation', { name: 'Main' });
  return within(nav)
    .getAllByRole('link')
    .map((a) => a.textContent ?? '');
}

const READER = ['Home', 'Search', 'Communities', 'Library', 'Profile'];
const WRITER = ['My stories', 'Stats'];
const EDITOR = ['Review queue', 'Publish queue', 'Moderation', 'Editorial stats'];
const ADMIN = ['Dashboard', 'Users', 'Categories & tags', 'Activity log', 'AI metrics', 'Settings'];

describe('LeftRail', () => {
  it('shows Home and Communities to logged-out visitors', () => {
    renderWithProviders(<LeftRail />);
    expect(labels()).toEqual(['Home', 'Communities']);
  });

  it.each<[Role, string[]]>([
    ['READER', READER],
    ['WRITER', [...READER, ...WRITER]],
    ['EDITOR', [...READER, ...EDITOR]],
    ['ADMIN', [...READER, ...WRITER, ...EDITOR, ...ADMIN]],
  ])('shows the right items for %s', (role, expected) => {
    renderWithProviders(<LeftRail />, {
      auth: { user: makeUser(role), status: 'authenticated' },
    });
    expect(labels()).toEqual(expected);
  });

  it('marks the current destination with aria-current', () => {
    renderWithProviders(<LeftRail />, {
      route: '/admin/users',
      auth: { user: makeUser('ADMIN'), status: 'authenticated' },
    });
    expect(screen.getByRole('link', { name: 'Users' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Dashboard' })).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
  });
});
