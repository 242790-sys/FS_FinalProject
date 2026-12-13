import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { Article } from '../../articles/entities/article.entity';

export interface StoredAlternative {
  label: string;
  confidence: number;
}

/** numeric(4,3) comes back from pg as a string. */
const numericTransformer = {
  to: (value: number | null | undefined) => value,
  from: (value: string | number | null) =>
    value === null || value === undefined ? 0 : Number(value),
};

/**
 * One classification result (docs/03 ai_suggestions). `suggestedCategory` is the raw model
 * label; mapping to a platform category happens at read time via `categories.ai_label`.
 */
@Entity({ name: 'ai_suggestions' })
export class AiSuggestion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'article_id', type: 'uuid' })
  articleId: string;

  @ManyToOne(() => Article, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'article_id' })
  article?: Article;

  @Column({ name: 'requested_by', type: 'uuid' })
  requestedBy: string;

  @Column({ name: 'model_version', type: 'varchar', length: 40 })
  modelVersion: string;

  @Column({ name: 'suggested_category', type: 'varchar', length: 60 })
  suggestedCategory: string;

  @Column({
    name: 'category_confidence',
    type: 'numeric',
    precision: 4,
    scale: 3,
    transformer: numericTransformer,
  })
  categoryConfidence: number;

  @Column({ name: 'alternative_categories', type: 'jsonb', default: [] })
  alternativeCategories: StoredAlternative[];

  @Column({ name: 'suggested_tags', type: 'text', array: true, default: [] })
  suggestedTags: string[];

  @Column({ name: 'accepted_category', type: 'boolean', nullable: true })
  acceptedCategory: boolean | null;

  @Column({
    name: 'accepted_tags',
    type: 'text',
    array: true,
    nullable: true,
  })
  acceptedTags: string[] | null;

  @Column({
    name: 'final_category_label',
    type: 'varchar',
    length: 60,
    nullable: true,
  })
  finalCategoryLabel: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
