import { describe, expect, it, vi } from 'vitest';
import { createWakeGate } from './wake';

/** A clock that only moves when the gate sleeps or the test says so. */
function clock() {
  let t = 1_000;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
    sleep: vi.fn(async (ms: number) => {
      t += ms;
    }),
  };
}

describe('server wake gate', () => {
  it('checks once, then lets requests through while the server keeps answering', async () => {
    const c = clock();
    const ping = vi.fn().mockResolvedValue(undefined);
    const gate = createWakeGate({ ping, now: c.now, sleep: c.sleep, idleMs: 60_000 });

    await gate.ready();
    await gate.ready();
    expect(ping).toHaveBeenCalledTimes(1);

    c.advance(50_000);
    gate.noteResponse();
    c.advance(50_000);
    await gate.ready();
    expect(ping).toHaveBeenCalledTimes(1);
  });

  it('checks again after a quiet spell, when the host may have gone to sleep', async () => {
    const c = clock();
    const ping = vi.fn().mockResolvedValue(undefined);
    const gate = createWakeGate({ ping, now: c.now, sleep: c.sleep, idleMs: 60_000 });
    await gate.ready();
    c.advance(61_000);
    await gate.ready();
    expect(ping).toHaveBeenCalledTimes(2);
  });

  it('waits while the server starts, shares one wait and announces it', async () => {
    const c = clock();
    const ping = vi
      .fn()
      .mockRejectedValueOnce(new Error('504'))
      .mockRejectedValueOnce(new Error('504'))
      .mockResolvedValue(undefined);
    const onWakingChange = vi.fn();
    const gate = createWakeGate({
      ping,
      now: c.now,
      sleep: c.sleep,
      retryDelayMs: 3_000,
      onWakingChange,
    });

    await Promise.all([gate.ready(), gate.ready(), gate.ready()]);
    expect(ping).toHaveBeenCalledTimes(3);
    expect(c.sleep).toHaveBeenCalledTimes(2);
    expect(onWakingChange.mock.calls).toEqual([[true], [false]]);
  });

  it('says nothing when the server answers at once', async () => {
    const c = clock();
    const onWakingChange = vi.fn();
    const gate = createWakeGate({
      ping: vi.fn().mockResolvedValue(undefined),
      now: c.now,
      sleep: c.sleep,
      onWakingChange,
    });
    await gate.ready();
    expect(onWakingChange).not.toHaveBeenCalled();
  });

  it('gives up after the longest wait, so the request fails the normal way', async () => {
    const c = clock();
    const ping = vi.fn().mockRejectedValue(new Error('down'));
    const onWakingChange = vi.fn();
    const gate = createWakeGate({
      ping,
      now: c.now,
      sleep: c.sleep,
      maxWaitMs: 10_000,
      retryDelayMs: 3_000,
      onWakingChange,
    });
    await expect(gate.ready()).resolves.toBeUndefined();
    expect(ping).toHaveBeenCalledTimes(5);
    expect(onWakingChange.mock.calls).toEqual([[true], [false]]);

    // Not marked awake: the next request checks again.
    await gate.ready();
    expect(ping.mock.calls.length).toBeGreaterThan(5);
  });
});
