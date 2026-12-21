/**
 * Waiting for a sleeping server (free hosting). Off unless the build sets
 * VITE_WAKE_CHECK=true, so local development is unchanged.
 *
 * A hosted API that has been idle sleeps, and the first request can time out while it
 * starts. Retrying that request could send a form or a one-time refresh token twice, so
 * instead every request first waits until `GET /health` answers. After that the server
 * counts as awake while it keeps answering; after a long quiet spell it is checked again.
 */

export interface WakeGateOptions {
  /** Resolves when the server answered; rejects while it is still starting. */
  ping: () => Promise<void>;
  /** Quiet time after which the server may be asleep again (the host sleeps after 15 min). */
  idleMs?: number;
  /** Give up waiting after this long and let the request fail normally. */
  maxWaitMs?: number;
  retryDelayMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Told when a wait starts and ends, for the "waking up" notice. */
  onWakingChange?: (waking: boolean) => void;
}

export interface WakeGate {
  /** Resolves once the server is known to be awake, or once waiting has given up. */
  ready(): Promise<void>;
  /** Any answer from the server shows it is awake. */
  noteResponse(): void;
}

const MINUTE = 60_000;

export function createWakeGate({
  ping,
  idleMs = 10 * MINUTE,
  maxWaitMs = 3 * MINUTE,
  retryDelayMs = 3_000,
  now = Date.now,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  onWakingChange,
}: WakeGateOptions): WakeGate {
  let lastAnswer: number | null = null;
  let waiting: Promise<void> | null = null;

  const awake = () => lastAnswer !== null && now() - lastAnswer < idleMs;

  async function wait(): Promise<void> {
    const started = now();
    let announced = false;
    try {
      for (;;) {
        try {
          await ping();
          lastAnswer = now();
          return;
        } catch {
          if (now() - started >= maxWaitMs) return;
          if (!announced) {
            announced = true;
            onWakingChange?.(true);
          }
          await sleep(retryDelayMs);
        }
      }
    } finally {
      if (announced) onWakingChange?.(false);
    }
  }

  return {
    ready() {
      if (awake()) return Promise.resolve();
      // Single flight: requests made while waiting share one check.
      waiting ??= wait().finally(() => {
        waiting = null;
      });
      return waiting;
    },
    noteResponse() {
      lastAnswer = now();
    },
  };
}

export const WAKE_CHECK_ENABLED = import.meta.env.VITE_WAKE_CHECK === 'true';

type Listener = (waking: boolean) => void;
const listeners = new Set<Listener>();

/** For the notice: called with true while the app waits for the server. */
export function subscribeWaking(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function publishWaking(waking: boolean): void {
  for (const listener of listeners) listener(waking);
}
