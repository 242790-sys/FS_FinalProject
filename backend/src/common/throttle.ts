/**
 * Route-level throttle limits, resolved lazily so tests can override them via env.
 * Defaults: login 10/min, register 5/min (docs/08 §1).
 */
export const ONE_MINUTE_MS = 60_000;

function envLimit(key: string, fallback: number): () => number {
  return () => {
    const value = Number(process.env[key]);
    return Number.isInteger(value) && value > 0 ? value : fallback;
  };
}

export const LOGIN_THROTTLE = {
  default: { limit: envLimit('THROTTLE_LOGIN_LIMIT', 10), ttl: ONE_MINUTE_MS },
};

export const REGISTER_THROTTLE = {
  default: {
    limit: envLimit('THROTTLE_REGISTER_LIMIT', 5),
    ttl: ONE_MINUTE_MS,
  },
};

/** Comment/feedback creation: per user (not per IP), 10/min by default (FR-06). */
export const commentLimit = envLimit('THROTTLE_COMMENT_LIMIT', 10);

/** AI summary requests: per user, 5/min by default. The daily limits are in `ai` config. */
export const summaryLimit = envLimit('THROTTLE_SUMMARY_LIMIT', 5);

/** Joining communities: per user, 10/min by default (FR-13). */
export const communityJoinLimit = envLimit('THROTTLE_COMMUNITY_JOIN_LIMIT', 10);

/** New community posts: per user, 5/min by default (FR-13). */
export const communityPostLimit = envLimit('THROTTLE_COMMUNITY_POST_LIMIT', 5);

/** New community comments: per user, 10/min by default (FR-13). */
export const communityCommentLimit = envLimit(
  'THROTTLE_COMMUNITY_COMMENT_LIMIT',
  10,
);

/** View tracking (`POST /articles/:id/view`): per IP, 30/min by default (M8). */
export const VIEW_THROTTLE = {
  default: { limit: envLimit('THROTTLE_VIEW_LIMIT', 30), ttl: ONE_MINUTE_MS },
};
