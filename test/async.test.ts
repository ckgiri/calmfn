import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { debounceAsync, throttleAsync, CancelError } from '../src/index';

/** Track a promise's outcome without leaving an unhandled rejection around. */
function track<T>(p: Promise<T>) {
  const r: { done: boolean; ok: boolean; value?: T; error?: unknown } = { done: false, ok: false };
  p.then(
    (v) => Object.assign(r, { done: true, ok: true, value: v }),
    (e) => Object.assign(r, { done: true, ok: false, error: e }),
  );
  return r;
}

const tick = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('debounceAsync', () => {
  it('gives every call in a burst the result of the one call to fn', async () => {
    const fn = vi.fn((q: string) => `results for ${q}`);
    const search = debounceAsync(fn, 100);
    const a = search('c');
    const b = search('ca');
    const c = search('cal');
    expect(a).toBe(b);
    expect(b).toBe(c);
    await vi.advanceTimersByTimeAsync(100);
    await expect(a).resolves.toBe('results for cal');
    await expect(c).resolves.toBe('results for cal');
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('waits for async fn results', async () => {
    const fn = vi.fn(async (x: number) => {
      await new Promise((r) => setTimeout(r, 1000));
      return x * 2;
    });
    const d = debounceAsync(fn, 50);
    const r = track(d(21));
    await vi.advanceTimersByTimeAsync(50);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(r.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(r.value).toBe(42);
  });

  it('a new burst gets a new promise and a new result', async () => {
    let n = 0;
    const d = debounceAsync(() => ++n, 10);
    const p1 = d();
    await vi.advanceTimersByTimeAsync(10);
    const p2 = d();
    expect(p2).not.toBe(p1);
    await vi.advanceTimersByTimeAsync(10);
    await expect(p1).resolves.toBe(1);
    await expect(p2).resolves.toBe(2);
  });

  it('rejects every waiting call when fn throws or rejects', async () => {
    const d = debounceAsync((mode: string) => {
      if (mode === 'throw') throw new Error('sync boom');
      return Promise.reject(new Error('async boom'));
    }, 10);
    const a = track(d('x'));
    const b = track(d('throw'));
    await vi.advanceTimersByTimeAsync(10);
    expect((a.error as Error).message).toBe('sync boom');
    expect((b.error as Error).message).toBe('sync boom');
    const c = track(d('reject'));
    await vi.advanceTimersByTimeAsync(10);
    expect((c.error as Error).message).toBe('async boom');
  });

  it('forwards `this` and arguments', async () => {
    const obj = {
      base: 1,
      add: debounceAsync(function (this: { base: number }, a: number, b: number) {
        return this.base + a + b;
      }, 10),
    };
    const p = obj.add(2, 3);
    await vi.advanceTimersByTimeAsync(10);
    await expect(p).resolves.toBe(6);
  });

  it('leading: true resolves the first call right away and later calls with the trailing result', async () => {
    const fn = vi.fn((x: number) => x);
    const d = debounceAsync(fn, 100, { leading: true });
    const first = track(d(1));
    const second = track(d(2));
    const third = track(d(3));
    await tick();
    expect(first.value).toBe(1);
    expect(second.done).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(second.value).toBe(3);
    expect(third.value).toBe(3);
    expect(fn.mock.calls).toEqual([[1], [3]]);
  });

  it('leading only: ignored calls resolve right away with the latest result', async () => {
    const fn = vi.fn((x: number) => x);
    const d = debounceAsync(fn, 100, { leading: true, trailing: false });
    const first = track(d(1));
    const ignored = track(d(2));
    await tick();
    expect(first.value).toBe(1);
    expect(ignored.value).toBe(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('ignored calls share a rejection from the call they were merged into', async () => {
    const d = debounceAsync(
      async () => {
        throw new Error('nope');
      },
      100,
      { leading: true, trailing: false },
    );
    const first = track(d());
    const ignored = track(d());
    await tick();
    expect((first.error as Error).message).toBe('nope');
    expect((ignored.error as Error).message).toBe('nope');
  });

  it('maxWait settles waiting calls during a long burst', async () => {
    const fn = vi.fn((x: number) => x);
    const d = debounceAsync(fn, 100, { maxWait: 200 });
    const results: ReturnType<typeof track<number>>[] = [];
    for (let t = 0; t < 300; t += 50) {
      results.push(track(d(t)));
      await vi.advanceTimersByTimeAsync(50);
    }
    // The first four calls were merged into the maxWait call at 200ms
    expect(results.slice(0, 4).map((r) => r.value)).toEqual([150, 150, 150, 150]);
    await vi.advanceTimersByTimeAsync(100);
    expect(results.slice(4).map((r) => r.value)).toEqual([250, 250]);
  });

  it('throws if leading and trailing are both false', () => {
    expect(() => debounceAsync(() => 1, 10, { leading: false, trailing: false })).toThrow(TypeError);
    expect(() => throttleAsync(() => 1, 10, { leading: false, trailing: false })).toThrow(TypeError);
  });

  it('validates its arguments like debounce', () => {
    expect(() => debounceAsync(1 as never)).toThrow(TypeError);
    expect(() => debounceAsync(() => 1, -5)).toThrow(RangeError);
    expect(() => throttleAsync(() => 1, NaN)).toThrow(RangeError);
  });

  describe('cancel', () => {
    it('rejects waiting calls with a CancelError and does not call fn', async () => {
      const fn = vi.fn();
      const d = debounceAsync(fn, 100);
      const r = track(d());
      d.cancel();
      await tick();
      expect(r.error).toBeInstanceOf(CancelError);
      expect((r.error as CancelError).name).toBe('CancelError');
      expect((r.error as CancelError).message).toBe('calmfn: cancelled');
      await vi.advanceTimersByTimeAsync(1000);
      expect(fn).not.toHaveBeenCalled();
    });

    it('can reject with a custom reason', async () => {
      const d = debounceAsync(() => 1, 100);
      const r = track(d());
      d.cancel('superseded');
      await tick();
      expect(r.error).toBe('superseded');
      // the custom reason is only used once
      const r2 = track(d());
      d.cancel();
      await tick();
      expect(r2.error).toBeInstanceOf(CancelError);
    });

    it('does not cause unhandled rejections when nobody awaits', async () => {
      const handler = vi.fn();
      process.on('unhandledRejection', handler);
      try {
        const d = debounceAsync(() => 1, 100);
        d();
        d();
        d.cancel();
        await vi.advanceTimersByTimeAsync(1000);
        vi.useRealTimers();
        await new Promise((r) => setTimeout(r, 10));
        expect(handler).not.toHaveBeenCalled();
      } finally {
        process.off('unhandledRejection', handler);
      }
    });

    it('does not affect a call that already ran', async () => {
      const d = debounceAsync((x: number) => x, 100, { leading: true });
      const first = track(d(1));
      const second = track(d(2));
      d.cancel();
      await tick();
      expect(first.value).toBe(1);
      expect(second.error).toBeInstanceOf(CancelError);
    });

    it('cancel when nothing is waiting is harmless', () => {
      const d = debounceAsync(() => 1, 10);
      expect(() => d.cancel()).not.toThrow();
    });
  });

  describe('flush', () => {
    it('runs the scheduled call now and resolves with its result', async () => {
      const fn = vi.fn((x: number) => x + 1);
      const d = debounceAsync(fn, 100);
      const waiting = track(d(1));
      const flushed = d.flush();
      await expect(flushed).resolves.toBe(2);
      expect(waiting.value).toBe(2);
      expect(fn).toHaveBeenCalledTimes(1);
      expect(d.pending()).toBe(false);
    });

    it('resolves with the latest result (or undefined) when nothing is scheduled', async () => {
      const d = debounceAsync((x: number) => x, 10);
      await expect(d.flush()).resolves.toBeUndefined();
      d(5);
      await vi.advanceTimersByTimeAsync(10);
      await expect(d.flush()).resolves.toBe(5);
    });
  });

  describe('signal', () => {
    it('rejects waiting calls with the abort reason, and later calls too', async () => {
      const fn = vi.fn();
      const ac = new AbortController();
      const d = debounceAsync(fn, 100, { signal: ac.signal });
      const r = track(d());
      ac.abort(new Error('unmounted'));
      await tick();
      expect((r.error as Error).message).toBe('unmounted');
      const later = track(d());
      await tick();
      expect((later.error as Error).message).toBe('unmounted');
      await vi.advanceTimersByTimeAsync(1000);
      expect(fn).not.toHaveBeenCalled();
      expect(d.pending()).toBe(false);
    });

    it('uses the default AbortError', async () => {
      const ac = new AbortController();
      const d = debounceAsync(() => 1, 100, { signal: ac.signal });
      const r = track(d());
      ac.abort();
      await tick();
      expect((r.error as DOMException).name).toBe('AbortError');
    });

    it('an already-aborted signal rejects every call', async () => {
      const fn = vi.fn();
      const d = debounceAsync(fn, 10, { signal: AbortSignal.abort('gone'), leading: true });
      await expect(d()).rejects.toBe('gone');
      expect(fn).not.toHaveBeenCalled();
    });
  });

  it('a call made from inside fn gets its own result', async () => {
    let first = true;
    let inner: Promise<string> | undefined;
    const d: (x: string) => Promise<string> = debounceAsync((x: string) => {
      if (first) {
        first = false;
        inner = d('inner');
      }
      return x;
    }, 10);
    const outer = d('outer');
    await vi.advanceTimersByTimeAsync(10);
    await expect(outer).resolves.toBe('outer');
    await vi.advanceTimersByTimeAsync(10);
    await expect(inner).resolves.toBe('inner');
  });
});

describe('throttleAsync', () => {
  it('runs right away, then once at the end of the wait for the calls in between', async () => {
    const fn = vi.fn((x: number) => x);
    const t = throttleAsync(fn, 100);
    const a = track(t(1));
    const b = track(t(2));
    const c = track(t(3));
    await tick();
    expect(a.value).toBe(1);
    expect(b.done).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    expect(b.value).toBe(3);
    expect(c.value).toBe(3);
    expect(fn.mock.calls).toEqual([[1], [3]]);
  });

  it('trailing: false resolves dropped calls with the latest result', async () => {
    const fn = vi.fn(async (x: number) => x);
    const t = throttleAsync(fn, 100, { trailing: false });
    const a = track(t(1));
    const b = track(t(2));
    await tick();
    expect(a.value).toBe(1);
    expect(b.value).toBe(1);
    await vi.advanceTimersByTimeAsync(100);
    const c = track(t(3));
    await tick();
    expect(c.value).toBe(3);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('leading: false resolves every call with the trailing result', async () => {
    const t = throttleAsync((x: number) => x, 100, { leading: false });
    const a = track(t(1));
    const b = track(t(2));
    await vi.advanceTimersByTimeAsync(100);
    expect(a.value).toBe(2);
    expect(b.value).toBe(2);
  });

  it('a call right after a trailing call waits for the next slot', async () => {
    const t = throttleAsync((x: number) => x, 100);
    track(t(1));
    track(t(2));
    await vi.advanceTimersByTimeAsync(150);
    const late = track(t(3));
    await vi.advanceTimersByTimeAsync(49);
    expect(late.done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(late.value).toBe(3);
  });

  it('supports cancel and signal', async () => {
    const ac = new AbortController();
    const t = throttleAsync((x: number) => x, 100, { signal: ac.signal });
    const a = track(t(1));
    const b = track(t(2));
    ac.abort('stop');
    await tick();
    expect(a.value).toBe(1);
    expect(b.error).toBe('stop');
  });
});
