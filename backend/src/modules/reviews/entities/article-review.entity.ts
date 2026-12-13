import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ReviewDecision } from '../../../common/enums/review-decision.enum';
import { Article } from '../../articles/entities/article.entity';
import { User } from '../../users/entities/user.entity';

/** Append-only: one row per editorial decision (no update or delete paths exist). */
@Entity({ name: 'article_reviews' })
@Index('idx_reviews_article', ['articleId', 'createdAt'])
export class ArticleReview {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'article_id', type: 'uuid' })
  articleId: string;

  @ManyToOne(() => Article, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'article_id' })
  article?: Article;

  @Column({ name: 'reviewer_id', type: 'uuid' })
  reviewerId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'reviewer_id' })
  reviewer?: User;

  /** articles.current_version at decision time: the version that was reviewed (the SUBMIT snapshot). */
  @Column({ name: 'version_number', type: 'integer' })
  versionNumber: number;

  @Column({
    type: 'enum',
    enum: ReviewDecision,
    enumName: 'review_decision',
  })
  decision: ReviewDecision;

  @Column({ type: 'text', nullable: true })
  feedback: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
