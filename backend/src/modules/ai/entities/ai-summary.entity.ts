import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

/** A summary a hosted model wrote for editors (docs/03 ai_summaries). Never public. */
@Entity({ name: 'ai_summaries' })
export class AiSummary {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'article_id', type: 'uuid' })
  articleId: string;

  @Column({ name: 'requested_by', type: 'uuid' })
  requestedBy: string;

  @Column({ type: 'varchar', length: 80 })
  model: string;

  /** SHA-256 of the title and text that were summarised. */
  @Column({ name: 'content_hash', type: 'char', length: 64 })
  contentHash: string;

  @Column({ type: 'text' })
  summary: string;

  @Column({ name: 'key_points', type: 'text', array: true })
  keyPoints: string[];

  /** The story was too long, so only its first part was read. */
  @Column({ type: 'boolean', default: false })
  truncated: boolean;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
