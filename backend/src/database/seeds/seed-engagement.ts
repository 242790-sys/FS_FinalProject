/**
 * M5 demo data: comments (with replies and one hidden comment), editorial feedback, likes
 * and sample notifications. Keys refer to articles in seed-content.ts and users in
 * seed-users.ts. Plain text only (comments are never HTML).
 */

export interface SeedComment {
  key: string;
  /** Seed article key. */
  article: string;
  author: string;
  body: string;
  /** Key of the top-level comment this answers (listed earlier). */
  parent?: string;
  type?: 'PUBLIC' | 'EDITORIAL';
  /** Hidden by this moderator. */
  hiddenBy?: string;
  /** Hours after the article was published (or submitted, for feedback). */
  hoursAfter: number;
}

const R1 = 'reader1@sonder.test';
const R2 = 'reader2@sonder.test';
const R3 = 'reader3@sonder.test';
const W1 = 'writer1@sonder.test';
const W2 = 'writer2@sonder.test';
const W3 = 'writer3@sonder.test';
const E1 = 'editor1@sonder.test';
const E2 = 'editor2@sonder.test';

export const SEED_COMMENTS: readonly SeedComment[] = [
  {
    key: 'c-corner-1',
    article: 'biz-corner-shop',
    author: R1,
    body: 'Our corner shop started doing parcel pickups last year and it is busier than ever. Good to see the numbers behind it.',
    hoursAfter: 3,
  },
  {
    key: 'c-corner-1-r1',
    article: 'biz-corner-shop',
    author: W3,
    parent: 'c-corner-1',
    body: 'Thanks! Parcel pickups came up in almost every interview. It brings people in who then buy milk on the way out.',
    hoursAfter: 5,
  },
  {
    key: 'c-corner-1-r2',
    article: 'biz-corner-shop',
    author: R2,
    parent: 'c-corner-1',
    body: 'Same here. The owner knows everyone by name, which no supermarket app will ever manage.',
    hoursAfter: 9,
  },
  {
    key: 'c-corner-2',
    article: 'biz-corner-shop',
    author: R3,
    body: 'Buy cheap followers and likes at my site, link in bio!!!',
    hiddenBy: E2,
    hoursAfter: 11,
  },
  {
    key: 'c-corner-3',
    article: 'biz-corner-shop',
    author: W1,
    body: 'Would love a follow-up on how rents are affecting these shops.',
    hoursAfter: 20,
  },
  {
    key: 'c-fourday-1',
    article: 'biz-four-day-week',
    author: R2,
    body: 'We trialled this at my office. Meetings got shorter, which nobody complained about.',
    hoursAfter: 2,
  },
  {
    key: 'c-fourday-1-r1',
    article: 'biz-four-day-week',
    author: W1,
    parent: 'c-fourday-1',
    body: 'Shorter meetings were the most common change people mentioned. Did your trial become permanent?',
    hoursAfter: 4,
  },
  {
    key: 'c-boring-1',
    article: 'tech-boring-software',
    author: R1,
    body: 'Boring software is the best kind of software. Nothing pages you at 3am.',
    hoursAfter: 6,
  },
  {
    key: 'c-boring-2',
    article: 'tech-boring-software',
    author: E1,
    body: 'A good reminder that reliability is a feature.',
    hoursAfter: 8,
  },
  {
    key: 'c-boring-2-r1',
    article: 'tech-boring-software',
    author: W2,
    parent: 'c-boring-2',
    body: 'Thank you. That line nearly became the title.',
    hoursAfter: 10,
  },
  {
    key: 'f-coworking-1',
    article: 'wf-changes-coworking',
    author: E2,
    type: 'EDITORIAL',
    body: 'The middle section repeats the opening statistic. Could you cut it and add one quote from a member instead?',
    hoursAfter: 21,
  },
  {
    key: 'f-coworking-1-r1',
    article: 'wf-changes-coworking',
    author: W1,
    type: 'EDITORIAL',
    parent: 'f-coworking-1',
    body: 'Will do. I have a quote from the founder I left out, I will add it this week.',
    hoursAfter: 23,
  },
];

/** Readers and writers who like seeded published articles (pattern in run-seed.ts). */
export const SEED_LIKERS: readonly string[] = [R1, R2, R3, W1, W2, W3, E1, E2];

export interface SeedNotification {
  key: string;
  recipient: string;
  type: string;
  /** Seed article key. */
  article: string;
  /** Title prefix; the article title is appended. */
  prefix: string;
  /** `write` → /write/:id, `review` → /editor/review/:id, `article` → /article/:slug */
  link: 'write' | 'review' | 'article';
  hoursAgo: number;
  read?: boolean;
}

export const SEED_NOTIFICATIONS: readonly SeedNotification[] = [
  {
    key: 'n-w1-changes',
    recipient: W1,
    type: 'CHANGES_REQUESTED',
    article: 'wf-changes-coworking',
    prefix: 'Changes requested: ',
    link: 'write',
    hoursAgo: 6,
  },
  {
    key: 'n-w1-review-started',
    recipient: W1,
    type: 'REVIEW_STARTED',
    article: 'wf-review-ferry',
    prefix: 'An editor is reviewing ',
    link: 'write',
    hoursAgo: 3,
  },
  {
    key: 'n-w1-published',
    recipient: W1,
    type: 'PUBLISHED',
    article: 'biz-four-day-week',
    prefix: 'Published: ',
    link: 'article',
    hoursAgo: 120,
    read: true,
  },
  {
    key: 'n-w1-comment',
    recipient: W1,
    type: 'NEW_COMMENT',
    article: 'biz-four-day-week',
    prefix: 'New comment on ',
    link: 'article',
    hoursAgo: 2,
  },
  {
    key: 'n-w2-approved',
    recipient: W2,
    type: 'APPROVED',
    article: 'wf-approved-choir',
    prefix: 'Approved: ',
    link: 'write',
    hoursAgo: 8,
  },
  {
    key: 'n-w2-comment',
    recipient: W2,
    type: 'NEW_COMMENT',
    article: 'tech-boring-software',
    prefix: 'New comment on ',
    link: 'article',
    hoursAgo: 30,
    read: true,
  },
  {
    key: 'n-w3-rejected',
    recipient: W3,
    type: 'REJECTED',
    article: 'wf-rejected-crypto',
    prefix: 'Not accepted: ',
    link: 'write',
    hoursAgo: 12,
  },
  {
    key: 'n-w3-comment',
    recipient: W3,
    type: 'NEW_COMMENT',
    article: 'biz-corner-shop',
    prefix: 'New comment on ',
    link: 'article',
    hoursAgo: 4,
  },
  {
    key: 'n-e1-submission',
    recipient: E1,
    type: 'NEW_SUBMISSION',
    article: 'wf-review-esports',
    prefix: 'New submission: ',
    link: 'review',
    hoursAgo: 5,
  },
  {
    key: 'n-e2-submission',
    recipient: E2,
    type: 'NEW_SUBMISSION',
    article: 'wf-review-esports',
    prefix: 'New submission: ',
    link: 'review',
    hoursAgo: 5,
  },
];
