/**
 * Coalesces high-frequency text deltas into at most one flush per animation
 * frame. LLMs can emit dozens of tokens per frame; dispatching each one would
 * re-render (and re-parse Markdown) far more often than the screen refreshes.
 */
export interface DeltaBuffer {
  push(delta: string): void;
  /** Flushes buffered text synchronously (e.g. before a terminal state). */
  flush(): void;
  /** Drops buffered text and cancels any scheduled flush. */
  dispose(): void;
}

type Scheduler = {
  request: (callback: () => void) => number;
  cancel: (handle: number) => void;
};

const defaultScheduler: Scheduler =
  typeof window !== "undefined" && typeof window.requestAnimationFrame === "function"
    ? {
        request: (cb) => window.requestAnimationFrame(cb),
        cancel: (h) => window.cancelAnimationFrame(h),
      }
    : {
        request: (cb) => setTimeout(cb, 16) as unknown as number,
        cancel: (h) => clearTimeout(h),
      };

export function createDeltaBuffer(
  onFlush: (text: string) => void,
  scheduler: Scheduler = defaultScheduler,
): DeltaBuffer {
  let buffer = "";
  let handle: number | null = null;
  let disposed = false;

  const flush = () => {
    if (handle !== null) {
      scheduler.cancel(handle);
      handle = null;
    }
    if (disposed || buffer.length === 0) return;
    const text = buffer;
    buffer = "";
    onFlush(text);
  };

  return {
    push(delta) {
      if (disposed || delta.length === 0) return;
      buffer += delta;
      if (handle === null) {
        handle = scheduler.request(() => {
          handle = null;
          flush();
        });
      }
    },
    flush,
    dispose() {
      disposed = true;
      buffer = "";
      if (handle !== null) scheduler.cancel(handle);
      handle = null;
    },
  };
}
