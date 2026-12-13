import { useMemo } from 'react';
import { diffText, hasChanges, htmlToText, type DiffPart } from '../../lib/versions';
import type { ArticleDetail, ArticleVersion } from '../../types';
import './VersionDiff.css';

function DiffText({ parts }: { parts: DiffPart[] }) {
  return (
    <div className="diff-text">
      {parts.map((p, i) =>
        p.kind === 'added' ? (
          <ins key={i} className="diff-added">
            <span className="visually-hidden">[added: </span>
            {p.value}
            <span className="visually-hidden">]</span>
          </ins>
        ) : p.kind === 'removed' ? (
          <del key={i} className="diff-removed">
            <span className="visually-hidden">[removed: </span>
            {p.value}
            <span className="visually-hidden">]</span>
          </del>
        ) : (
          <span key={i}>{p.value}</span>
        ),
      )}
    </div>
  );
}

function DiffField({ label, parts }: { label: string; parts: DiffPart[] }) {
  const changed = hasChanges(parts);
  return (
    <section className="diff-field" aria-label={label}>
      <h3>
        {label}
        <span className="diff-field-state"> · {changed ? 'Changed' : 'No changes'}</span>
      </h3>
      {changed ? (
        <DiffText parts={parts} />
      ) : parts.some((p) => p.value.trim()) ? (
        <p className="muted diff-unchanged">Same in both versions.</p>
      ) : (
        <p className="muted diff-unchanged">Empty in both versions.</p>
      )}
    </section>
  );
}

/**
 * Word-level comparison of a version (before) with the current story (after).
 * Additions are underlined and removals struck through, each with a hidden text label,
 * so the meaning never depends on colour (DESIGN.md).
 */
export function VersionDiff({
  version,
  current,
}: {
  version: ArticleVersion;
  current: ArticleDetail;
}) {
  const fields = useMemo(
    () => ({
      title: diffText(version.title ?? '', current.title ?? ''),
      excerpt: diffText(version.excerpt ?? '', current.excerpt ?? ''),
      body: diffText(htmlToText(version.bodyHtml), htmlToText(current.bodyHtml)),
    }),
    [version, current],
  );

  const versionTags = [...version.tagSlugs].sort();
  const currentTags = current.tags.map((t) => t.slug).sort();
  const categoryChanged = (version.category?.id ?? null) !== (current.category?.id ?? null);
  const tagsChanged = versionTags.join(',') !== currentTags.join(',');
  const nothingChanged =
    !categoryChanged &&
    !tagsChanged &&
    !hasChanges(fields.title) &&
    !hasChanges(fields.excerpt) &&
    !hasChanges(fields.body);

  return (
    <div className="version-diff">
      <p className="diff-legend">
        Changes from v{version.versionNumber} to the current version (v{current.currentVersion}).{' '}
        <ins className="diff-added">Underlined</ins> text was added;{' '}
        <del className="diff-removed">struck-through</del> text was removed.
      </p>
      {nothingChanged && (
        <p className="diff-none" role="status">
          This version has the same content as the current one.
        </p>
      )}
      <DiffField label="Title" parts={fields.title} />
      <DiffField label="Excerpt" parts={fields.excerpt} />
      <DiffField label="Story" parts={fields.body} />
      {(categoryChanged || tagsChanged) && (
        <section className="diff-field" aria-label="Category and tags">
          <h3>Category and tags</h3>
          <dl className="readonly-list diff-meta">
            {categoryChanged && (
              <>
                <dt>Category</dt>
                <dd>
                  {version.category?.name ?? 'None'} <span aria-hidden="true">→</span>
                  <span className="visually-hidden"> changed to </span>{' '}
                  {current.category?.name ?? 'None'}
                </dd>
              </>
            )}
            {tagsChanged && (
              <>
                <dt>Tags</dt>
                <dd>
                  {versionTags.join(', ') || 'None'} <span aria-hidden="true">→</span>
                  <span className="visually-hidden"> changed to </span>{' '}
                  {currentTags.join(', ') || 'None'}
                </dd>
              </>
            )}
          </dl>
        </section>
      )}
    </div>
  );
}
