import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { CommentState, CommentType } from '../../../common/enums/comment.enum';
import { Article } from '../../articles/entities/article.entity';
import { User } from '../../users/entities/user.entity';

/**
 * A plain-text comment (never HTML). PUBLIC comments appear under published articles;
 * EDITORIAL ones form the author ↔ editor feedback thread. One level of replies.
 */
@Entity({ name: 'comments' })
export class Comment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'article_id', type: 'uuid' })
  articleId: string;

  @ManyToOne(() => Article, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'article_id' })
  article?: Article;

  @Column({ name: 'author_id', type: 'uuid' })
  authorId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author_id' })
  author?: User;

  @Column({ name: 'parent_id', type: 'uuid', nullable: true })
  parentId: string | null;

  @Column({
    type: 'enum',
    enum: CommentType,
    enumName: 'comment_type',
    default: CommentType.PUBLIC,
  })
  type: CommentType;

  @Column({ type: 'varchar', length: 2000 })
  body: string;

  @Column({
    type: 'enum',
    enum: CommentState,
    enumName: 'comment_state',
    default: CommentState.VISIBLE,
  })
  state: CommentState;

  @Column({ name: 'moderated_by', type: 'uuid', nullable: true })
  moderatedBy: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'moderated_by' })
  moderator?: User | null;

  @Column({ name: 'moderated_at', type: 'timestamptz', nullable: true })
  moderatedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
