import { ArticleStatus } from '../../../common/enums/article-status.enum';
import { ArticleCategoryDto } from '../../articles/dto/article.dto';
import { ArticleVersion } from '../entities/article-version.entity';
import { VersionReason } from '../version-rules';

export interface VersionUserDto {
  id: string;
  name: string;
}

/** One entry of `GET /articles/:id/versions` (newest first). */
export interface VersionSummaryDto {
  versionNumber: number;
  reason: VersionReason;
  restoredFrom: number | null;
  statusAtSave: ArticleStatus;
  createdBy: VersionUserDto;
  createdAt: Date;
  title: string;
}

/** `GET /articles/:id/versions/:n`: the full read-only snapshot. */
export interface VersionDetailDto extends VersionSummaryDto {
  excerpt: string | null;
  bodyHtml: string;
  /** null when the snapshot had no category or the category was deleted since. */
  category: ArticleCategoryDto | null;
  tagSlugs: string[];
}

export function toVersionSummaryDto(v: ArticleVersion): VersionSummaryDto {
  return {
    versionNumber: v.versionNumber,
    reason: v.reason,
    restoredFrom: v.restoredFrom ?? null,
    statusAtSave: v.statusAtSave,
    createdBy: { id: v.createdBy, name: v.creator?.name ?? '' },
    createdAt: v.createdAt,
    title: v.title,
  };
}

export function toVersionDetailDto(v: ArticleVersion): VersionDetailDto {
  return {
    ...toVersionSummaryDto(v),
    excerpt: v.excerpt ?? null,
    bodyHtml: v.bodyHtml,
    category: v.category
      ? { id: v.category.id, name: v.category.name, slug: v.category.slug }
      : null,
    tagSlugs: [...(v.tagSlugs ?? [])],
  };
}
