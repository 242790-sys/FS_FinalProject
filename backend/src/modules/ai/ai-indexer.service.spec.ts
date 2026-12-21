import { ConfigService } from '@nestjs/config';
import { waitUntil } from '@vercel/functions';
import { DataSource } from 'typeorm';
import { AppConfig } from '../../config/configuration';
import { AiClient } from './ai.client';
import { AiIndexerService, EMPTY_INDEX_RETRY_MS } from './ai-indexer.service';

jest.mock('@vercel/functions', () => ({ waitUntil: jest.fn() }));
const waitUntilMock = waitUntil as jest.Mock;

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

describe('AiIndexerService background work on Vercel', () => {
  const article = { id: 'a1', title: 'T', text: 'Body', tags: ['x'] };
  let reindex: jest.Mock;
  let indexer: AiIndexerService;

  beforeEach(() => {
    waitUntilMock.mockClear();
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

  it('keeps the function alive until the upsert after a publish finishes', async () => {
    indexer.reindexOneInBackground('a1');
    expect(waitUntilMock).toHaveBeenCalledTimes(1);
    await waitUntilMock.mock.calls[0][0];
    expect(reindex).toHaveBeenCalledWith([article], false, expect.anything());
  });

  it('keeps the function alive until an empty-index rebuild finishes', async () => {
    expect(indexer.rebuildIfEmpty(0, 1_000_000)).toBe(true);
    expect(waitUntilMock).toHaveBeenCalledTimes(1);
    await waitUntilMock.mock.calls[0][0];
    expect(reindex).toHaveBeenCalledWith([article], true, expect.anything());
  });

  it('hands over promises that never reject, even when the AI call fails', async () => {
    reindex.mockRejectedValue(new Error('AI down'));
    indexer.reindexOneInBackground('a1');
    indexer.rebuildIfEmpty(0, 1_000_000);
    for (const [promise] of waitUntilMock.mock.calls as [Promise<unknown>][]) {
      await expect(promise).resolves.toBeUndefined();
    }
  });

  it('starts nothing after shutdown', () => {
    indexer.onApplicationShutdown();
    indexer.reindexOneInBackground('a1');
    expect(waitUntilMock).not.toHaveBeenCalled();
  });
});
