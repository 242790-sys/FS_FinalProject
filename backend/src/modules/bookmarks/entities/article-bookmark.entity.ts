import { CreateDateColumn, Entity, PrimaryColumn } from 'typeorm';

/** A user saves an article at most once (PK user_id, article_id). Private to that user. */
@Entity({ name: 'article_bookmarks' })
export class ArticleBookmark {
  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId: string;

  @PrimaryColumn({ name: 'article_id', type: 'uuid' })
  articleId: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
