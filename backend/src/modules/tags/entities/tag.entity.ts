import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity({ name: 'tags' })
export class Tag {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Display name as first typed (trimmed). */
  @Column({ type: 'varchar', length: 40 })
  name: string;

  /** Normalised, unique identity of the tag. */
  @Column({ type: 'varchar', length: 50, unique: true })
  slug: string;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}
