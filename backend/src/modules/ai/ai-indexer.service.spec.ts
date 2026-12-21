import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { AppConfig } from '../../config/configuration';
import { AiClient } from './ai.client';
import { AiIndexerService, EMPTY_INDEX_RETRY_MS } from './ai-indexer.service';

describe('AiIndexerService.rebuildIfEmpty', () => {
  const article = { id: 'a1', title: 'T', text: 'Body', tags: ['x'] };
  let reindex: jest.Mock;
  let indexer: AiIndexerService;

  beforeEach(() => {
    reindex = jest.fn().mockResolvedValue(1);
    const dataSource = {
      query: jest.fn().mockResolvedValue([article]),
    } as unknown as DataSource;
    const ai = { reindex } as unknown as AiClient;
    const config = {
      get: () => ({ reindexOnStart: false }),
    } as unknown as ConfigService<AppConfig, true>;
    indexer = new AiIndexerService(dataSource, ai, config);
  });

  const settle = () => new Promise((resolve) => setImmediate(resolve));

  it('rebuilds the whole index when the AI service reports it empty', async () => {
    expect(indexer.rebuildIfEmpty(0, 1_000_000)).toBe(true);
    await settle();
    expect(reindex).toHaveBeenCalledWith([article], true, expect.anything());
  });

  it('does nothing while the index has articles, or when the AI does not say', () => {
    expect(indexer.rebuildIfEmpty(3)).toBe(false);
    expect(indexer.rebuildIfEmpty(null)).toBe(false);
    expect(reindex).not.toHaveBeenCalled();
  });

  it('runs one rebuild at a time and at most once a minute', async () => {
    const t = 1_000_000;
    expect(indexer.rebuildIfEmpty(0, t)).toBe(true);
    expect(indexer.rebuildIfEmpty(0, t + 1)).toBe(false);
    await settle();
    expect(indexer.rebuildIfEmpty(0, t + EMPTY_INDEX_RETRY_MS - 1)).toBe(false);
    expect(indexer.rebuildIfEmpty(0, t + EMPTY_INDEX_RETRY_MS)).toBe(true);
    await settle();
    expect(reindex).toHaveBeenCalledTimes(2);
  });

  it('only logs a failed rebuild, and can try again later', async () => {
    reindex.mockRejectedValueOnce(new Error('AI down'));
    expect(indexer.rebuildIfEmpty(0, 1_000_000)).toBe(true);
    await settle();
    expect(indexer.rebuildIfEmpty(0, 1_000_000 + EMPTY_INDEX_RETRY_MS)).toBe(
      true,
    );
  });

  it('stops after shutdown', () => {
    indexer.onApplicationShutdown();
    expect(indexer.rebuildIfEmpty(0)).toBe(false);
  });
});
