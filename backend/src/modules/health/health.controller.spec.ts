import { DataSource } from 'typeorm';
import { AiClient } from '../ai/ai.client';
import { AiIndexerService } from '../ai/ai-indexer.service';
import { HealthController } from './health.controller';

describe('HealthController', () => {
  const make = (health: jest.Mock) => {
    const rebuildIfEmpty = jest.fn().mockReturnValue(true);
    const controller = new HealthController(
      { query: jest.fn().mockResolvedValue([]) } as unknown as DataSource,
      { health } as unknown as AiClient,
      { rebuildIfEmpty } as unknown as AiIndexerService,
    );
    return { controller, rebuildIfEmpty };
  };

  it('asks for an index rebuild when the AI reports an empty index', async () => {
    const { controller, rebuildIfEmpty } = make(
      jest
        .fn()
        .mockResolvedValue({ status: 'ok', modelVersion: 'v', indexed: 0 }),
    );
    await expect(controller.check()).resolves.toEqual({
      status: 'ok',
      db: 'up',
      ai: 'up',
    });
    expect(rebuildIfEmpty).toHaveBeenCalledWith(0);
  });

  it('stays up and asks for nothing when the AI is down', async () => {
    const { controller, rebuildIfEmpty } = make(
      jest.fn().mockRejectedValue(new Error('down')),
    );
    await expect(controller.check()).resolves.toMatchObject({ ai: 'down' });
    expect(rebuildIfEmpty).not.toHaveBeenCalled();
  });

  it('answers the liveness check without touching the database or the AI', () => {
    const health = jest.fn();
    const { controller } = make(health);
    expect(controller.live()).toEqual({ status: 'ok' });
    expect(health).not.toHaveBeenCalled();
  });
});
