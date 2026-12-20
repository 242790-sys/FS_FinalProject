import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';
import { CommunityMemberStatus, CommunityRole } from '../community.enums';

/** One person in one community (PK community_id, user_id). */
@Entity({ name: 'community_members' })
export class CommunityMember {
  @PrimaryColumn({ name: 'community_id', type: 'uuid' })
  communityId: string;

  @PrimaryColumn({ name: 'user_id', type: 'uuid' })
  userId: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'user_id' })
  user?: User;

  @Column({
    type: 'enum',
    enum: CommunityRole,
    enumName: 'community_role',
    default: CommunityRole.MEMBER,
  })
  role: CommunityRole;

  @Column({
    type: 'enum',
    enum: CommunityMemberStatus,
    enumName: 'community_member_status',
    default: CommunityMemberStatus.ACTIVE,
  })
  status: CommunityMemberStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
