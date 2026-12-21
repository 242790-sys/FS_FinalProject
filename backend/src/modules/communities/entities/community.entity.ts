import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Category } from '../../categories/entities/category.entity';
import { CommunityVisibility } from '../community.enums';

/** A discussion group on one topic (docs/03 communities). Archived, never deleted. */
@Entity({ name: 'communities' })
export class Community {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  /** Set once from the first name, so shared links keep working after a rename. */
  @Column({ type: 'varchar', length: 90, unique: true })
  slug: string;

  @Column({ type: 'varchar', length: 500 })
  description: string;

  @Column({ name: 'category_id', type: 'uuid' })
  categoryId: string;

  @ManyToOne(() => Category, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'category_id' })
  category?: Category;

  @Column({
    type: 'enum',
    enum: CommunityVisibility,
    enumName: 'community_visibility',
    default: CommunityVisibility.PUBLIC,
  })
  visibility: CommunityVisibility;

  @Column({ name: 'created_by', type: 'uuid' })
  createdBy: string;

  /** ACTIVE members. Changed only while the community row is locked. */
  @Column({ name: 'member_count', type: 'int', default: 0 })
  memberCount: number;

  /** VISIBLE posts. Changed only while the community row is locked. */
  @Column({ name: 'post_count', type: 'int', default: 0 })
  postCount: number;

  @Column({ name: 'archived_at', type: 'timestamptz', nullable: true })
  archivedAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
