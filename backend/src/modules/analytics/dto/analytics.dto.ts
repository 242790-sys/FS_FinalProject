import { AnalyticsRange } from '../analytics-range';

/** Response shapes of /analytics/* (docs/04 §11). Dates are `YYYY-MM-DD` (UTC). */

export interface WriterTotalsDto {
  views: number;
  comments: number;
  likes: number;
  published: number;
}

export interface WriterArticleStatsDto {
  id: string;
  title: string;
  slug: string | null;
  status: string;
  publishedAt: string | null;
  /** Within the range. */
  views: number;
  comments: number;
  likes: number;
  /** All time (`articles.view_count`). */
  totalViews: number;
}

export interface WriterAnalyticsDto {
  range: AnalyticsRange;
  from: string;
  to: string;
  totals: WriterTotalsDto;
  previousTotals: WriterTotalsDto;
  viewsPerDay: { date: string; views: number }[];
  articles: WriterArticleStatsDto[];
  mostPopular: {
    id: string;
    title: string;
    slug: string | null;
    views: number;
  } | null;
}

export interface EditorActivityDto {
  at: string;
  actor: { id: string; name: string };
  action: string;
  article: { id: string; title: string };
}

export interface EditorAnalyticsDto {
  range: AnalyticsRange;
  from: string;
  to: string;
  pendingReviews: number;
  awaitingPublish: number;
  avgTimeInReviewHours: number | null;
  decisionsPerWeek: {
    week: string;
    approved: number;
    changesRequested: number;
    rejected: number;
  }[];
  myDecisions: number;
  recentActivity: EditorActivityDto[];
}

export interface AdminAnalyticsDto {
  range: AnalyticsRange;
  from: string;
  to: string;
  usersByRole: { role: string; count: number }[];
  registrationsPerWeek: { week: string; count: number }[];
  articlesByStatus: { status: string; count: number }[];
  publishedPerWeek: { week: string; count: number }[];
  commentsPerWeek: { week: string; count: number }[];
  viewsPerWeek: { week: string; count: number }[];
  topCategories: {
    slug: string;
    name: string;
    published: number;
    views: number;
  }[];
  totals: {
    users: number;
    publishedArticles: number;
    comments: number;
    views: number;
  };
}
