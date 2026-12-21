export type Role = 'ADMIN' | 'EDITOR' | 'WRITER' | 'READER';

export const ROLES: readonly Role[] = ['ADMIN', 'EDITOR', 'WRITER', 'READER'];

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: 'Admin',
  EDITOR: 'Editor',
  WRITER: 'Writer',
  READER: 'Reader',
};

export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: Role;
  bio: string | null;
  avatarUrl: string | null;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  meta: PageMeta;
}

/** Raw activity-log row. The backend sends `createdAt`/`metadata`; docs name them `at`/`meta`. */
export interface ActivityLog {
  id: string | number;
  actorId?: string | null;
  actor?: { id: string; name: string; email?: string; role?: string } | null;
  action: string;
  entityType: string;
  entityId: string | null;
  entityTitle?: string | null;
  ip?: string | null;
  ipHash?: string | null;
  metadata?: Record<string, unknown> | null;
  meta?: Record<string, unknown> | null;
  createdAt?: string;
  at?: string;
}

export interface ApiErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
  details?: { field: string; message: string }[];
  path?: string;
  timestamp?: string;
}

export interface LoginResponse {
  accessToken: string;
  user: UserDto;
}

// ── M2: articles, categories, tags ──────────────────────────────────────────

export type ArticleStatus =
  'DRAFT' | 'UNDER_REVIEW' | 'CHANGES_REQUESTED' | 'APPROVED' | 'PUBLISHED' | 'REJECTED';

export const ARTICLE_STATUSES: readonly ArticleStatus[] = [
  'DRAFT',
  'UNDER_REVIEW',
  'CHANGES_REQUESTED',
  'APPROVED',
  'PUBLISHED',
  'REJECTED',
];

/** Statuses in which the author may change content (docs/05 §5). */
export const EDITABLE_STATUSES: readonly ArticleStatus[] = ['DRAFT', 'CHANGES_REQUESTED'];

export interface CategoryRef {
  id: string;
  name: string;
  slug: string;
}

export interface TagRef {
  id: string;
  name: string;
  slug: string;
}

export interface AuthorRef {
  id: string;
  name: string;
  avatarUrl: string | null;
}

export interface ArticleSummary {
  id: string;
  title: string;
  slug: string | null;
  excerpt: string | null;
  coverImageUrl: string | null;
  status: ArticleStatus;
  readingMinutes: number;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  category: CategoryRef | null;
  tags: TagRef[];
  author: AuthorRef;
  createdAt: string;
  updatedAt: string;
  submittedAt: string | null;
  publishedAt: string | null;
  /** Number of the newest version (article_versions, M4). */
  currentVersion: number;
}

export interface ArticleDetail extends ArticleSummary {
  /** Sanitised by the server before it is stored and returned. */
  bodyHtml: string;
  /** `GET /articles/slug/:slug` only, when logged in (M5). */
  likedByMe?: boolean;
  /** Same, for the caller's Library. */
  savedByMe?: boolean;
}

export interface ArticleInput {
  title: string;
  excerpt?: string;
  bodyHtml?: string;
  categoryId?: string | null;
  tags?: string[];
}

export type ArticleSort = 'newest' | 'oldest' | 'popular' | 'relevance';

export interface Category extends CategoryRef {
  description: string | null;
  aiLabel: string | null;
  articleCount: number;
}

export interface CategoryInput {
  name: string;
  description?: string | null;
  aiLabel?: string | null;
}

export interface PopularTag extends TagRef {
  count: number;
}

// ── M3: editorial workflow ──────────────────────────────────────────────────

export type ReviewDecision = 'APPROVED' | 'CHANGES_REQUESTED' | 'REJECTED';

export interface UserRef {
  id: string;
  name: string;
}

/** One row of an article's review history (append-only, newest first). */
export interface Review {
  id: string;
  decision: ReviewDecision;
  feedback: string | null;
  reviewer: UserRef;
  versionNumber: number | null;
  createdAt: string;
}

export interface ReviewInput {
  decision: ReviewDecision;
  feedback?: string;
  /** With APPROVED: approve and publish in one action (docs/05 T8). */
  publish?: boolean;
}

/** Review queue row: an UNDER_REVIEW article plus the editor who opened it, if any. */
export interface ReviewQueueItem extends ArticleSummary {
  reviewingBy: UserRef | null;
}

/** Submit-check fields returned in a 422 `ARTICLE_INCOMPLETE` (docs/07 §4.2). */
export type SubmitField = 'title' | 'body' | 'category' | 'tags';

export interface SubmitProblem {
  field: string;
  message: string;
}

// ── M4: versioning ──────────────────────────────────────────────────────────

/** Why a version was recorded (docs/03 article_versions.reason). */
export type VersionReason = 'CREATE' | 'SAVE' | 'SUBMIT' | 'RESTORE' | 'PUBLISH';

/** One row of `GET /articles/:id/versions` (newest first). */
export interface ArticleVersionSummary {
  versionNumber: number;
  reason: VersionReason;
  /** For RESTORE: the version that was copied. */
  restoredFrom: number | null;
  statusAtSave: ArticleStatus;
  createdBy: UserRef;
  createdAt: string;
  title: string;
}

/** Full snapshot from `GET /articles/:id/versions/:n`. */
export interface ArticleVersion extends ArticleVersionSummary {
  excerpt: string | null;
  bodyHtml: string;
  category: CategoryRef | null;
  tagSlugs: string[];
}

// ── M5: comments, likes, notifications ──────────────────────────────────────

/** VISIBLE comments carry a body; HIDDEN / DELETED come back with `body: null`. */
export type CommentState = 'VISIBLE' | 'HIDDEN' | 'DELETED';

export interface CommentDto {
  id: string;
  body: string | null;
  state: CommentState;
  author: AuthorRef;
  /** Set on replies (one level only). */
  parentId: string | null;
  createdAt: string;
  updatedAt: string;
  /** Community comments only: they can be edited. */
  editedAt?: string | null;
  replies: CommentDto[];
}

export interface CommentInput {
  body: string;
  parentId?: string;
}

/** A row of `GET /moderation/comments`: a public comment plus the story it is on. */
export interface ModerationComment extends CommentDto {
  article: { id: string; title: string; slug: string | null };
}

export type NotificationType =
  | 'NEW_SUBMISSION'
  | 'REVIEW_STARTED'
  | 'CHANGES_REQUESTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PUBLISHED'
  | 'NEW_COMMENT'
  | 'COMMENT_REPLY';

export interface NotificationDto {
  id: string;
  type: NotificationType;
  title: string;
  /** In-app path, e.g. `/write/:id#feedback` or `/article/:slug`. */
  link: string | null;
  articleId: string | null;
  readAt: string | null;
  createdAt: string;
}

// ── M6: AI suggestions & related articles ───────────────────────────────────

/** One predicted category. `categoryId`/`name` are null when no Sonder category maps to the label. */
export interface AiCategoryGuess {
  label: string;
  categoryId: string | null;
  name: string | null;
  /** 0–1. */
  confidence: number;
}

export interface AiRelatedRef {
  id: string;
  title: string;
  slug: string;
  score: number;
}

/** `POST /articles/:id/ai/suggest` (docs/04 §10). Context only: nothing is applied without a click. */
export interface AiSuggestion {
  id: string;
  modelVersion: string;
  category: AiCategoryGuess | null;
  alternatives: AiCategoryGuess[];
  tags: string[];
  /** Absent from `GET /articles/:id/ai/latest`. */
  related?: AiRelatedRef[];
  lowConfidence: boolean;
}

/** `/articles/:id/ai/summary` (docs/04 §10). Editors and admins only. */
export interface ArticleAiSummary {
  summary: string;
  keyPoints: string[];
  model: string;
  truncated: boolean;
  outdated: boolean;
  createdAt: string;
}

export interface AiAcceptanceInput {
  acceptedCategory: boolean;
  acceptedTags: string[];
}

export interface RelatedArticles {
  items: ArticleSummary[];
  source: 'ai' | 'fallback';
}

export interface AiLabelMetric {
  label: string;
  suggested: number;
  accepted: number;
  agreed: number;
}

/** `GET /admin/ai/metrics`. Rates are 0–1, or null when there is no data yet. */
export interface AiMetrics {
  modelVersion: string | null;
  suggestions: number;
  categoryAcceptanceRate: number | null;
  tagAcceptanceRate: number | null;
  agreementRate: number | null;
  byLabel: AiLabelMetric[];
}

// ── M7: search & discovery ──────────────────────────────────────────────────

/** All sort orders `GET /articles` accepts; `relevance` only means something with `q`. */
export type SearchSort = 'relevance' | 'newest' | 'oldest' | 'popular';

export type TagMode = 'any' | 'all';

/**
 * A search hit. `headline` is plain text in which matches are wrapped in « and »
 * (never HTML): split it into text and <mark> elements, never use innerHTML.
 */
export interface SearchResult extends ArticleSummary {
  headline?: string;
}

export interface SearchMeta extends PageMeta {
  query?: string;
}

export interface SearchResults {
  data: SearchResult[];
  meta: SearchMeta;
}

export interface FacetCount {
  slug: string;
  name: string;
  count: number;
}

export interface AuthorFacet {
  id: string;
  name: string;
  count: number;
}

/** `GET /search/facets`: counts for the current query and filters. */
export interface SearchFacets {
  categories: FacetCount[];
  tags: FacetCount[];
  authors: AuthorFacet[];
}

/** `GET /authors?q=` (top 10, for the author filter). */
export interface AuthorOption {
  id: string;
  name: string;
  avatarUrl: string | null;
  publishedCount: number;
}

/** `GET /users/:id/profile` (public). */
export interface UserProfile {
  id: string;
  name: string;
  bio: string | null;
  avatarUrl: string | null;
  role: Role;
  publishedCount: number;
  joinedAt: string;
}

// ── Analytics (M8, docs/04 §11) ──────────────────────────────────────────────

export type AnalyticsRange = '7d' | '30d' | '90d';

export interface WriterTotals {
  views: number;
  comments: number;
  likes: number;
  published: number;
}

export interface WriterArticleStats {
  id: string;
  title: string;
  slug: string;
  status: ArticleStatus;
  publishedAt: string | null;
  /** In the selected range. */
  views: number;
  comments: number;
  likes: number;
  /** All-time view count. */
  totalViews: number;
}

/** `GET /analytics/writer?range=` */
export interface WriterAnalytics {
  range: AnalyticsRange;
  totals: WriterTotals;
  previousTotals: WriterTotals;
  viewsPerDay: { date: string; views: number }[];
  articles: WriterArticleStats[];
  mostPopular: { id: string; title: string; slug: string; views: number } | null;
}

export interface EditorDecisionsWeek {
  /** Monday of the week, `YYYY-MM-DD`. */
  week: string;
  approved: number;
  changesRequested: number;
  rejected: number;
}

export interface EditorActivityItem {
  at: string;
  actor: { id: string; name: string };
  action: string;
  article: { id: string; title: string } | null;
}

/** `GET /analytics/editor?range=` */
export interface EditorAnalytics {
  pendingReviews: number;
  awaitingPublish: number;
  avgTimeInReviewHours: number | null;
  decisionsPerWeek: EditorDecisionsWeek[];
  myDecisions: number;
  recentActivity: EditorActivityItem[];
}

export interface WeekCount {
  week: string;
  count: number;
}

/** `GET /analytics/admin?range=` */
export interface AdminAnalytics {
  usersByRole: { role: Role; count: number }[];
  registrationsPerWeek: WeekCount[];
  articlesByStatus: { status: ArticleStatus; count: number }[];
  publishedPerWeek: WeekCount[];
  commentsPerWeek: WeekCount[];
  viewsPerWeek: WeekCount[];
  topCategories: { slug: string; name: string; published: number; views: number }[];
  totals: { users: number; publishedArticles: number; comments: number; views: number };
}

// ── Communities (FR-13) ─────────────────────────────────────────────────────

/** A person's role inside one community. Not the site-wide `Role`. */
export type CommunityRole = 'ADMINISTRATOR' | 'MODERATOR' | 'MEMBER';

/** "Administrator" is always "Community administrator" on screen: the site has admins too. */
export const COMMUNITY_ROLE_LABELS: Record<CommunityRole, string> = {
  ADMINISTRATOR: 'Community administrator',
  MODERATOR: 'Moderator',
  MEMBER: 'Member',
};

export interface CommunityMember {
  id: string;
  name: string;
  avatarUrl: string | null;
  role: CommunityRole;
  joinedAt: string;
}

export interface CommunitySummary {
  id: string;
  name: string;
  slug: string;
  description: string;
  visibility: 'PUBLIC' | 'PRIVATE';
  topic: CategoryRef;
  memberCount: number;
  /** Null when the caller can't read the community. */
  postCount: number | null;
  archived: boolean;
  createdAt: string;
  /** The caller's own membership. */
  membership: { role: CommunityRole; status: 'ACTIVE' | 'PENDING' | 'BLOCKED' } | null;
}

export interface CommunityDetail extends CommunitySummary {
  /** Administrator first, then moderators. Empty when the caller can't read the community. */
  team: CommunityMember[];
  can: {
    read: boolean;
    seeMembers: boolean;
    /** Write posts and comments. */
    takePart: boolean;
    moderate: boolean;
    manage: boolean;
    archive: boolean;
  };
  /** Site admins only: the administrator's account is deactivated. */
  needsAdministrator: boolean;
}

export interface CommunityInput {
  name: string;
  description: string;
  categoryId: string;
}

interface CommunityPostBase {
  id: string;
  /** HIDDEN reaches lists for moderators only. */
  state: 'VISIBLE' | 'HIDDEN';
  author: AuthorRef;
  community: { id: string; name: string; slug: string; archived: boolean };
  commentCount: number;
  createdAt: string;
  editedAt: string | null;
  lastActivityAt: string;
}

/** A row in a community's feed or in search. */
export interface CommunityPostSummary extends CommunityPostBase {
  title: string;
  excerpt: string;
  /** With a search: the matching part, with « » around the words found. */
  headline: string | null;
}

export interface CommunityPostDetail extends CommunityPostBase {
  /** Null, like `body`, when a moderator removed the post and the caller isn't one. */
  title: string | null;
  body: string | null;
  can: { comment: boolean; edit: boolean; remove: boolean; moderate: boolean };
}

export interface CommunityPostInput {
  title: string;
  body: string;
}

export type CommunityPostSort = 'relevance' | 'newest' | 'active';
