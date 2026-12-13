import { CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** A user likes an article at most once (PK article_id, user_id). */
@Entity({ name: 'article_likes' })
export class ArticleLike {
  @PrimaryColumn({ name: 'article_id', type: 'uuid' })
  articleId: string;

  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
