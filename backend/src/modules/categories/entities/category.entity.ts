import {
  Column,
  CreateDateColumn,
  Entity,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'categories' })
export class Category {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 60, unique: true })
  name: string;

  @Column({ type: 'varchar', length: 70, unique: true })
  slug: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  description: string | null;

  /** Model output label this category maps to (docs/06-ai-component.md). */
  @Column({ name: 'ai_label', type: 'varchar', length: 60, nullable: true })
  aiLabel: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt: Date;
}
