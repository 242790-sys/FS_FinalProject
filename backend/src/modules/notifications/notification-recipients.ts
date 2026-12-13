/** Longest title the column accepts (varchar(140)). */
export const NOTIFICATION_TITLE_MAX = 140;

/**
 * Who receives a notification: explicit recipients plus the users resolved from `role`
 * (already filtered to active accounts), minus `excludeIds` and the actor, without
 * duplicates. Order is stable (explicit first). Pure, so it is unit-tested directly.
 */
export function resolveRecipients(input: {
  recipientIds?: readonly (string | null | undefined)[];
  roleUserIds?: readonly string[];
  excludeIds?: readonly string[];
  actorId?: string | null;
}): string[] {
  const excluded = new Set<string>(input.excludeIds ?? []);
  if (input.actorId) excluded.add(input.actorId);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of [
    ...(input.recipientIds ?? []),
    ...(input.roleUserIds ?? []),
  ]) {
    if (!id || excluded.has(id) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/** Trims and shortens a title to fit the column, ending with "…" when cut. */
export function clampTitle(title: string): string {
  const clean = title.replace(/\s+/g, ' ').trim();
  return clean.length <= NOTIFICATION_TITLE_MAX
    ? clean
    : `${clean.slice(0, NOTIFICATION_TITLE_MAX - 1)}…`;
}
