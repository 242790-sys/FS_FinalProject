import type { CommentDto, NotificationDto } from '../types';

export function makeComment(overrides: Partial<CommentDto> = {}): CommentDto {
  return {
    id: 'c-1',
    body: 'Lovely piece.',
    state: 'VISIBLE',
    author: { id: 'reader-1', name: 'Rae Reader', avatarUrl: null },
    parentId: null,
    createdAt: '2026-12-10T10:00:00Z',
    updatedAt: '2026-12-10T10:00:00Z',
    replies: [],
    ...overrides,
  };
}

export function makeNotification(overrides: Partial<NotificationDto> = {}): NotificationDto {
  return {
    id: 'n-1',
    type: 'CHANGES_REQUESTED',
    title: 'Changes requested on “Learning to read slowly”',
    link: '/write/art-1#feedback',
    articleId: 'art-1',
    readAt: null,
    createdAt: '2026-12-10T10:00:00Z',
    ...overrides,
  };
}
