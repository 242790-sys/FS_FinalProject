import { HttpStatus, Injectable } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { ArticleStatus } from '../../common/enums/article-status.enum';
import { AppException } from '../../common/exceptions/app.exception';
import { slugify } from '../../common/utils/slugify';
import {
  ActivityAction,
  EntityType,
} from '../activity-logs/activity-log.constants';
import { ActivityLogService } from '../activity-logs/activity-logs.service';
import {
  CategoryDto,
  CreateCategoryDto,
  toCategoryDto,
  UpdateCategoryDto,
} from './dto/category.dto';
import { Category } from './entities/category.entity';

export function categoryNotFound(): AppException {
  return new AppException(
    HttpStatus.NOT_FOUND,
    'NOT_FOUND',
    'Category not found.',
  );
}

/** "1 article", "3 articles", or "" for none. */
function counted(n: number, one: string, many: string): string {
  return n > 0 ? `${n} ${n === 1 ? one : many}` : '';
}

function emptyToNull(value: string | null | undefined): string | null {
  return value ? value : null;
}

@Injectable()
export class CategoriesService {
  constructor(
    @InjectRepository(Category)
    private readonly categories: Repository<Category>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly activityLogs: ActivityLogService,
  ) {}

  /** All categories, alphabetical, each with its count of published articles. */
  async listWithCounts(): Promise<CategoryDto[]> {
    const { entities, raw } = await this.categories
      .createQueryBuilder('c')
      .addSelect(
        (sub) =>
          sub
            .select('COUNT(*)::int')
            .from('articles', 'a')
            .where('a.category_id = c.id')
            .andWhere('a.status = :published')
            .andWhere('a.deleted_at IS NULL'),
        'published_count',
      )
      .setParameter('published', ArticleStatus.PUBLISHED)
      .orderBy('c.name', 'ASC')
      .getRawAndEntities<{ c_id: string; published_count: number }>();
    const counts = new Map(raw.map((r) => [r.c_id, Number(r.published_count)]));
    return entities.map((c) => toCategoryDto(c, counts.get(c.id) ?? 0));
  }

  async findById(
    id: string,
    manager?: EntityManager,
  ): Promise<Category | null> {
    const repo = manager ? manager.getRepository(Category) : this.categories;
    return repo.findOne({ where: { id } });
  }

  async create(actorId: string, dto: CreateCategoryDto): Promise<CategoryDto> {
    const slug = this.slugFor(dto.name);
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Category);
      await this.assertUnique(repo, dto.name, slug);
      const saved = await repo.save(
        repo.create({
          name: dto.name,
          slug,
          description: emptyToNull(dto.description),
          aiLabel: emptyToNull(dto.aiLabel),
        }),
      );
      await this.activityLogs.record(
        {
          actorId,
          action: ActivityAction.CATEGORY_CREATED,
          entityType: EntityType.CATEGORY,
          entityId: saved.id,
          metadata: { name: saved.name, slug: saved.slug },
        },
        manager,
      );
      return toCategoryDto(saved);
    });
  }

  async update(
    actorId: string,
    id: string,
    dto: UpdateCategoryDto,
  ): Promise<CategoryDto> {
    const saved = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Category);
      const category = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!category) throw categoryNotFound();

      const changes: Record<string, unknown> = {};
      if (dto.name !== undefined && dto.name !== category.name) {
        const slug = this.slugFor(dto.name);
        await this.assertUnique(repo, dto.name, slug, id);
        changes.name = { from: category.name, to: dto.name };
        category.name = dto.name;
        category.slug = slug;
      }
      if (dto.description !== undefined) {
        category.description = emptyToNull(dto.description);
      }
      if (dto.aiLabel !== undefined) {
        const next = emptyToNull(dto.aiLabel);
        if (next !== category.aiLabel) {
          changes.aiLabel = { from: category.aiLabel, to: next };
        }
        category.aiLabel = next;
      }
      const result = await repo.save(category);
      await this.activityLogs.record(
        {
          actorId,
          action: ActivityAction.CATEGORY_UPDATED,
          entityType: EntityType.CATEGORY,
          entityId: id,
          metadata: changes,
        },
        manager,
      );
      return result;
    });
    const count = await this.publishedCount(id);
    return toCategoryDto(saved, count);
  }

  /** Hard delete, only when no article (any status, even soft-deleted) or community uses it. */
  async remove(actorId: string, id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(Category);
      const category = await repo.findOne({
        where: { id },
        lock: { mode: 'pessimistic_write' },
      });
      if (!category) throw categoryNotFound();

      const rows: { articles: number; communities: number }[] =
        await manager.query(
          `SELECT (SELECT COUNT(*)::int FROM articles WHERE category_id = $1) AS articles,
                  (SELECT COUNT(*)::int FROM communities WHERE category_id = $1) AS communities`,
          [id],
        );
      const uses = [
        counted(Number(rows[0]?.articles ?? 0), 'article', 'articles'),
        counted(Number(rows[0]?.communities ?? 0), 'community', 'communities'),
      ].filter(Boolean);
      if (uses.length > 0) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'CATEGORY_IN_USE',
          `"${category.name}" is used by ${uses.join(' and ')}. Move them to another category before deleting it.`,
        );
      }
      await repo.delete({ id });
      await this.activityLogs.record(
        {
          actorId,
          action: ActivityAction.CATEGORY_DELETED,
          entityType: EntityType.CATEGORY,
          entityId: id,
          metadata: { name: category.name, slug: category.slug },
        },
        manager,
      );
    });
  }

  private async publishedCount(id: string): Promise<number> {
    const rows: { count: number }[] = await this.dataSource.query(
      `SELECT COUNT(*)::int AS count FROM articles
       WHERE category_id = $1 AND status = $2 AND deleted_at IS NULL`,
      [id, ArticleStatus.PUBLISHED],
    );
    return Number(rows[0]?.count ?? 0);
  }

  private slugFor(name: string): string {
    const slug = slugify(name, 70);
    if (!slug) {
      throw new AppException(
        HttpStatus.BAD_REQUEST,
        'VALIDATION_ERROR',
        'Name must contain at least one letter or digit.',
        [{ field: 'name', message: 'Must contain a letter or digit.' }],
      );
    }
    return slug;
  }

  private async assertUnique(
    repo: Repository<Category>,
    name: string,
    slug: string,
    exceptId?: string,
  ): Promise<void> {
    const qb = repo
      .createQueryBuilder('c')
      .where('(LOWER(c.name) = LOWER(:name) OR c.slug = :slug)', {
        name,
        slug,
      });
    if (exceptId) qb.andWhere('c.id <> :exceptId', { exceptId });
    const clash = await qb.getOne();
    if (clash) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'CATEGORY_EXISTS',
        `A category called "${clash.name}" already exists.`,
        [{ field: 'name', message: 'Already in use.' }],
      );
    }
  }
}
