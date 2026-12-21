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
import { Community } from './community.entity';

/**
 * A text post (docs/03 community_posts). DELETED rows stay, so comments keep their place.
 * The generated `search_vector` column is only used in SQL.
 */
@Entity({ name: 'community_posts' })
export class CommunityPost {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ name: 'community_id', type: 'uuid' })
  communityId: string;

  @ManyToOne(() => Community, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'community_id' })
  community?: Community;

  @Column({ name: 'author_id', type: 'uuid' })
  authorId: string;

  @ManyToOne(() => User, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'author_id' })
  author?: User;

  @Column({ type: 'varchar', length: 150 })
  title: string;

  /** Plain text. */
  @Column({ type: 'varchar', length: 5000 })
  body: string;

  @Column({
    type: 'enum',
    enum: CommentState,
    enumName: 'comment_state',
    default: CommentState.VISIBLE,
  })
  state: CommentState;

  /** VISIBLE comments and replies. Changed only while the community row is locked. */
  @Column({ name: 'comment_count', type: 'int', default: 0 })
  commentCount: number;

  @Column({ name: 'moderated_by', type: 'uuid', nullable: true })
  moderatedBy: string | null;

  @Column({ name: 'moderated_at', type: 'timestamptz', nullable: true })
  moderatedAt: Date | null;

  /** Posting and commenting move this; editing does not. */
  @Column({
    name: 'last_activity_at',
    type: 'timestamptz',
    default: () => 'now()',
  })
  lastActivityAt: Date;

  @Column({ name: 'edited_at', type: 'timestamptz', nullable: true })
  editedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
