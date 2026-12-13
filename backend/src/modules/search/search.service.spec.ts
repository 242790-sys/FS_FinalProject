import { DataSource, Repository } from 'typeorm';
import { Article } from '../articles/entities/article.entity';
import { escapeLike, SearchService } from './search.service';

describe('SearchService.authors', () => {
  function make(rows: unknown[] = []) {
    const query = jest.fn().mockResolvedValue(rows);
    const service = new SearchService(
      {} as Repository<Article>,
      { query } as unknown as DataSource,
    );
    return { service, query };
  }

  it('escapes LIKE wildcards', () => {
    expect(escapeLike('50%_off\\')).toBe('50\\%\\_off\\\\');
  });

  it('binds a lower-cased, escaped prefix and maps rows', async () => {
    const { service, query } = make([
      { id: 'u1', name: 'Ada', avatar_url: null, published_count: '3' },
    ]);
    const result = await service.authors('Ad%');
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('LIMIT $3');
    expect(sql).not.toContain('Ad');
    expect(params).toEqual(['PUBLISHED', 'ad\\%', 10]);
    expect(result).toEqual([
      { id: 'u1', name: 'Ada', avatarUrl: null, publishedCount: 3 },
    ]);
  });

  it('an empty query lists the most published authors', async () => {
    const { service, query } = make();
    await service.authors(undefined);
    expect((query.mock.calls[0] as [string, unknown[]])[1][1]).toBe('');
  });
});
