import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { CommentState } from '../../../common/enums/comment.enum';
import { User } from '../../users/entities/user.entity';
import { CommunityPost } from './community-post.entity';

/** A comment on a community post, or a reply to one (docs/03 community_comments). */
@Entity({ name: 'community_comments' })
export class CommunityComment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'post_id', type: 'uuid' })
  postId: string;

  @ManyToOne(() => CommunityPost, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'post_id' })
  post?: CommunityPost;

  @Column({ name: 'author_id', type: 'uuid' })
  authorId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author_id' })
  author?: User;

  /** Set on replies (one level only; a trigger checks it too). */
  @Column({ name: 'parent_id', type: 'uuid', nullable: true })
  parentId: string | null;

  /** Plain text. */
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

  @Column({ name: 'moderated_at', type: 'timestamptz', nullable: true })
  moderatedAt: Date | null;

  @Column({ name: 'edited_at', type: 'timestamptz', nullable: true })
  editedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
