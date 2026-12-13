import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { ArticleStatus } from '../../../common/enums/article-status.enum';
import { Article } from '../../articles/entities/article.entity';
import { Category } from '../../categories/entities/category.entity';
import { User } from '../../users/entities/user.entity';
import { VersionReason } from '../version-rules';

/**
 * Append-only content snapshot (docs/03 article_versions). Rows are only ever inserted by
 * VersionsService.snapshot(); a DB trigger rejects UPDATE/DELETE.
 */
@Entity({ name: 'article_versions' })
@Unique('uq_article_versions_number', ['articleId', 'versionNumber'])
export class ArticleVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'article_id', type: 'uuid' })
  articleId: string;

  @ManyToOne(() => Article, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'article_id' })
  article?: Article;

  @Column({ name: 'version_number', type: 'integer' })
  versionNumber: number;

  @Column({ type: 'varchar', length: 150 })
  title: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  excerpt: string | null;

  @Column({ name: 'body_html', type: 'text', default: '' })
  bodyHtml: string;

  @Column({ name: 'category_id', type: 'uuid', nullable: true })
  categoryId: string | null;

  @ManyToOne(() => Category, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'category_id' })
  category?: Category | null;

  /** Sorted tag slugs at snapshot time (an array, so deleting a tag never rewrites history). */
  @Column({ name: 'tag_slugs', type: 'text', array: true, default: '{}' })
  tagSlugs: string[];

  @Column({
    name: 'status_at_save',
    type: 'enum',
    enum: ArticleStatus,
    enumName: 'article_status',
  })
  statusAtSave: ArticleStatus;

  @Column({ type: 'varchar', length: 40 })
  reason: VersionReason;

  @Column({ name: 'restored_from', type: 'integer', nullable: true })
  restoredFrom: number | null;

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'created_by' })
  creator?: User;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
