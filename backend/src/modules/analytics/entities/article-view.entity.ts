import {
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Article } from '../../articles/entities/article.entity';
import { User } from '../../users/entities/user.entity';

/**
 * One counted article view (M8). Either `viewerId` (logged in) or `visitorKey` (HMAC of
 * the anonymous `sid_v` cookie), never both. No IP is stored. Written by ViewsService
 * with raw SQL; analytics reads it with aggregate queries.
 */
@Entity({ name: 'article_views' })
@Index('idx_views_article_time', ['articleId', 'viewedAt'])
@Index('idx_views_viewed_at', ['viewedAt'])
export class ArticleView {
  /** bigserial: returned by pg as a string. */
  @PrimaryGeneratedColumn('increment', { type: 'bigint' })
  id: string;

  @Column({ name: 'article_id', type: 'uuid' })
  articleId: string;

  @ManyToOne(() => Article, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'article_id' })
  article?: Article;

  @Column({ name: 'viewer_id', type: 'uuid', nullable: true })
  viewerId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'viewer_id' })
  viewer?: User | null;

  @Column({ name: 'visitor_key', type: 'varchar', length: 64, nullable: true })
  visitorKey: string | null;

  @Column({ name: 'viewed_at', type: 'timestamptz', default: () => 'now()' })
  viewedAt: Date;
}
