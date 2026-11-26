import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { debounce, throttle } from '../src/index';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('debounce', () => {
  it('calls once after wait ms of quiet, with the latest arguments', () => {
    const fn = vi.fn();
    const d = debounce(fn, 100);
    d(1);
    d(2);
    d(3);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(99);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(3);
  });

  it('restarts the wait on every call', () => {
    const fn = vi.fn();
    const d = debounce(fn, 100);
    for (let i = 0; i < 10; i++) {
      d(i);
      vi.advanceTimersByTime(50);
    }
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(50);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(9);
  });

  it('forwards all arguments and `this`', () => {
    const fn = vi.fn(function (this: unknown, ..._args: unknown[]) {
      return this;
    });
    const obj = { d: debounce(fn, 10) };
    obj.d('a', 2, null);
    vi.advanceTimersByTime(10);
    expect(fn).toHaveBeenCalledWith('a', 2, null);
    expect(fn.mock.contexts[0]).toBe(obj);
  });

  it('uses `this` from the latest call', () => {
    const fn = vi.fn(function (this: { id: number }) {
      return this.id;
    });
    const d = debounce(fn, 10);
    const a = { id: 1, d };
    const b = { id: 2, d };
    a.d();
    b.d();
    vi.advanceTimersByTime(10);
    expect(fn.mock.results[0]!.value).toBe(2);
  });

  it('returns the result of the last call to fn (lodash behaviour)', () => {
    const d = debounce((x: string) => x.toUpperCase(), 32);
    expect(d('a')).toBeUndefined();
    vi.advanceTimersByTime(32);
    expect(d('b')).toBe('A');
    expect(d('c')).toBe('A');
    vi.advanceTimersByTime(32);
    expect(d('d')).toBe('C');
  });

  it('defaults to a 0ms wait, still asynchronous', () => {
    const fn = vi.fn();
    const d = debounce(fn);
    d();
    d();
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(0);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('runs again for a new burst', () => {
    const fn = vi.fn();
    const d = debounce(fn, 50);
    d('a');
    vi.advanceTimersByTime(50);
    d('b');
    vi.advanceTimersByTime(50);
    expect(fn.mock.calls).toEqual([['a'], ['b']]);
  });

  it('does not leave timers behind', () => {
    const d = debounce(() => {}, 100);
    for (let i = 0; i < 100; i++) d();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(100);
    expect(vi.getTimerCount()).toBe(0);
  });

  describe('leading / trailing', () => {
    it('leading: true calls right away, and once more at the end if called again', () => {
      const fn = vi.fn((x: number) => x);
      const d = debounce(fn, 100, { leading: true });
      expect(d(1)).toBe(1);
      expect(fn).toHaveBeenCalledTimes(1);
      expect(d(2)).toBe(1);
      expect(d(3)).toBe(1);
      vi.advanceTimersByTime(100);
      expect(fn.mock.calls).toEqual([[1], [3]]);
    });

    it('leading: true with a single call only calls once', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100, { leading: true });
      d();
      vi.advanceTimersByTime(500);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('leading: true, trailing: false ignores calls during the wait', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100, { leading: true, trailing: false });
      d(1);
      d(2);
      vi.advanceTimersByTime(50);
      d(3);
      vi.advanceTimersByTime(100);
      expect(fn.mock.calls).toEqual([[1]]);
      d(4);
      expect(fn.mock.calls).toEqual([[1], [4]]);
    });

    it('leading and trailing both false never calls fn', () => {
      const fn = vi.fn();
      const d = debounce(fn, 10, { leading: false, trailing: false });
      d();
      vi.advanceTimersByTime(100);
      d();
      vi.advanceTimersByTime(100);
      expect(fn).not.toHaveBeenCalled();
    });

    it('a leading call after the wait starts a new burst', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100, { leading: true });
      d('a');
      vi.advanceTimersByTime(100);
      d('b');
      expect(fn.mock.calls).toEqual([['a'], ['b']]);
    });
  });

  describe('maxWait', () => {
    it('calls at least every maxWait ms during a long burst', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100, { maxWait: 250 });
      // call every 50ms for 1s: plain debounce would never fire
      for (let t = 0; t < 1000; t += 50) {
        d(t);
        vi.advanceTimersByTime(50);
      }
      vi.advanceTimersByTime(100);
      const times = fn.mock.calls.map((c) => c[0] as number);
      expect(times).toEqual([200, 450, 700, 950]);
    });

    it('is raised to wait if smaller', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100, { maxWait: 10 });
      d();
      vi.advanceTimersByTime(50);
      d();
      vi.advanceTimersByTime(49);
      expect(fn).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('maxWait equal to wait matches throttle for a steady stream of calls', () => {
      const a = vi.fn();
      const b = vi.fn();
      const d = debounce(a, 32, { maxWait: 32, leading: true });
      const t = throttle(b, 32);
      for (let i = 0; i < 20; i++) {
        d(i);
        t(i);
        vi.advanceTimersByTime(10);
      }
      vi.advanceTimersByTime(100);
      expect(a.mock.calls).toEqual(b.mock.calls);
    });

    it('works with leading: true', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100, { leading: true, maxWait: 200 });
      for (let t = 0; t <= 400; t += 50) {
        d(t);
        vi.advanceTimersByTime(50);
      }
      vi.advanceTimersByTime(200);
      expect(fn.mock.calls.map((c) => c[0])).toEqual([0, 150, 350, 400]);
    });

    it('does not call more than needed after a maxWait call', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100, { maxWait: 100 });
      d(1);
      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1000);
      expect(fn).toHaveBeenCalledTimes(1);
    });
  });

  describe('cancel / flush / pending', () => {
    it('cancel() drops the scheduled call', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100);
      d();
      expect(d.pending()).toBe(true);
      d.cancel();
      expect(d.pending()).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(fn).not.toHaveBeenCalled();
      expect(vi.getTimerCount()).toBe(0);
    });

    it('cancel() resets, so the next call can be a leading call again', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100, { leading: true });
      d(1);
      d(2);
      d.cancel();
      d(3);
      expect(fn.mock.calls).toEqual([[1], [3]]);
    });

    it('cancel() resets maxWait', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100, { maxWait: 150 });
      d();
      vi.advanceTimersByTime(90);
      d.cancel();
      d();
      vi.advanceTimersByTime(90);
      d();
      vi.advanceTimersByTime(59);
      expect(fn).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('cancel() when nothing is pending is harmless', () => {
      const d = debounce(() => 1, 10);
      expect(() => d.cancel()).not.toThrow();
    });

    it('flush() runs the scheduled call now and returns its result', () => {
      const fn = vi.fn((x: number) => x * 2);
      const d = debounce(fn, 100);
      d(1);
      d(5);
      expect(d.flush()).toBe(10);
      expect(fn).toHaveBeenCalledTimes(1);
      expect(d.pending()).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('flush() with nothing scheduled returns the last result without calling fn', () => {
      const fn = vi.fn((x: number) => x);
      const d = debounce(fn, 100);
      expect(d.flush()).toBeUndefined();
      d(7);
      vi.advanceTimersByTime(100);
      expect(d.flush()).toBe(7);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('flush() after a leading-only call does not call again', () => {
      const fn = vi.fn(() => 'x');
      const d = debounce(fn, 100, { leading: true });
      d();
      expect(d.pending()).toBe(false); // nothing left to run
      expect(d.flush()).toBe('x');
      expect(fn).toHaveBeenCalledTimes(1);
      expect(d.pending()).toBe(false);
    });

    it('pending() is true only while a call is scheduled', () => {
      const d = debounce(() => {}, 100, { leading: true });
      d();
      expect(d.pending()).toBe(false);
      d();
      expect(d.pending()).toBe(true);
      vi.advanceTimersByTime(100);
      expect(d.pending()).toBe(false);
      const t = throttle(() => {}, 100, { trailing: false });
      t();
      t();
      expect(t.pending()).toBe(false);
    });

    it('pending() is false after the call runs', () => {
      const d = debounce(() => {}, 100);
      expect(d.pending()).toBe(false);
      d();
      expect(d.pending()).toBe(true);
      vi.advanceTimersByTime(100);
      expect(d.pending()).toBe(false);
    });
  });

  describe('signal', () => {
    it('aborting cancels the scheduled call and ignores later calls', () => {
      const fn = vi.fn((x: number) => x);
      const ac = new AbortController();
      const d = debounce(fn, 100, { signal: ac.signal, leading: true });
      expect(d(1)).toBe(1);
      d(2);
      ac.abort();
      expect(d.pending()).toBe(false);
      vi.advanceTimersByTime(1000);
      expect(d(3)).toBe(1);
      vi.advanceTimersByTime(1000);
      expect(fn.mock.calls).toEqual([[1]]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it('an already-aborted signal means fn is never called', () => {
      const fn = vi.fn();
      const d = debounce(fn, 10, { signal: AbortSignal.abort(), leading: true });
      d();
      vi.advanceTimersByTime(100);
      expect(fn).not.toHaveBeenCalled();
      expect(d.pending()).toBe(false);
    });
  });

  describe('edge cases', () => {
    it('supports calling itself from inside fn', () => {
      const calls: number[] = [];
      const d: (n: number) => void = debounce((n: number) => {
        calls.push(n);
        if (n < 3) d(n + 1);
      }, 10);
      d(1);
      vi.advanceTimersByTime(100);
      expect(calls).toEqual([1, 2, 3]);
    });

    it('supports calling itself from inside fn with leading: true', () => {
      const calls: number[] = [];
      const d: (n: number) => void = debounce(
        (n: number) => {
          calls.push(n);
          if (n === 1) d(2);
        },
        10,
        { leading: true },
      );
      d(1);
      vi.advanceTimersByTime(100);
      expect(calls).toEqual([1, 2]);
    });

    it('errors from a leading call reach the caller', () => {
      const d = debounce(
        () => {
          throw new Error('boom');
        },
        10,
        { leading: true },
      );
      expect(() => d()).toThrow('boom');
      // the wait still started, so the next call is scheduled rather than run right away
      expect(d()).toBeUndefined();
      expect(d.pending()).toBe(true);
    });

    it('keeps working after fn throws on the trailing edge', () => {
      let fail = true;
      const fn = vi.fn(() => {
        if (fail) throw new Error('boom');
        return 'ok';
      });
      const d = debounce(fn, 10);
      d();
      expect(() => vi.advanceTimersByTime(10)).toThrow('boom');
      fail = false;
      d();
      vi.advanceTimersByTime(10);
      expect(fn).toHaveBeenCalledTimes(2);
      expect(d.flush()).toBe('ok');
    });

    it('copes with the system clock going backwards', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100);
      vi.setSystemTime(new Date('2030-01-01T00:00:10Z'));
      d();
      vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
      vi.advanceTimersByTime(100);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('works with real timers', async () => {
      vi.useRealTimers();
      const fn = vi.fn();
      const d = debounce(fn, 5);
      d(1);
      d(2);
      await new Promise((r) => setTimeout(r, 30));
      expect(fn.mock.calls).toEqual([[2]]);
    });
  });

  describe('validation', () => {
    it('throws for a non-function', () => {
      expect(() => debounce(null as never, 10)).toThrow(TypeError);
      expect(() => throttle('x' as never, 10)).toThrow(TypeError);
    });

    it.each([-1, NaN, Infinity, '100', null])('throws for wait = %s', (wait) => {
      expect(() => debounce(() => {}, wait as number)).toThrow(RangeError);
      expect(() => throttle(() => {}, wait as number)).toThrow(RangeError);
    });

    it('throws for an invalid maxWait', () => {
      expect(() => debounce(() => {}, 10, { maxWait: -1 })).toThrow(/maxWait/);
      expect(() => debounce(() => {}, 10, { maxWait: Infinity })).toThrow(/maxWait/);
    });

    it('throws for an invalid signal', () => {
      expect(() => debounce(() => {}, 10, { signal: {} as AbortSignal })).toThrow(/signal/);
      expect(() => throttle(() => {}, 10, { signal: 'x' as never })).toThrow(/signal/);
    });

    it('treats maxWait: undefined as not set', () => {
      const fn = vi.fn();
      const d = debounce(fn, 100, { maxWait: undefined });
      for (let i = 0; i < 10; i++) {
        d();
        vi.advanceTimersByTime(50);
      }
      expect(fn).not.toHaveBeenCalled();
    });
  });
});

describe('throttle', () => {
  it('calls right away, then at most once per wait with the latest arguments', () => {
    const fn = vi.fn();
    const t = throttle(fn, 100);
    t(1);
    expect(fn.mock.calls).toEqual([[1]]);
    t(2);
    t(3);
    expect(fn).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(100);
    expect(fn.mock.calls).toEqual([[1], [3]]);
  });

  it('a single call runs once', () => {
    const fn = vi.fn();
    const t = throttle(fn, 100);
    t();
    vi.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('runs regularly during a continuous stream of calls', () => {
    const fn = vi.fn();
    const t = throttle(fn, 100);
    for (let ms = 0; ms < 1000; ms += 10) {
      t(ms);
      vi.advanceTimersByTime(10);
    }
    vi.advanceTimersByTime(100);
    const times = fn.mock.calls.map((c) => c[0] as number);
    // leading call, then every 100ms with the latest arguments, then one trailing call
    expect(times).toEqual([0, 90, 190, 290, 390, 490, 590, 690, 790, 890, 990]);
    const at: number[] = [];
    const t2 = throttle(() => at.push(Date.now() - start), 100);
    const start = Date.now();
    for (let ms = 0; ms < 1000; ms += 10) {
      t2();
      vi.advanceTimersByTime(10);
    }
    vi.advanceTimersByTime(100);
    expect(at).toEqual([0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
  });

  it('returns the latest result', () => {
    const t = throttle((x: number) => x, 32);
    expect(t(1)).toBe(1);
    expect(t(2)).toBe(1);
    vi.advanceTimersByTime(32);
    expect(t(3)).toBe(2);
    vi.advanceTimersByTime(32);
    expect(t(4)).toBe(3);
  });

  it('never calls twice within wait, even right after a trailing call (unlike lodash)', () => {
    const at: number[] = [];
    const t = throttle(() => at.push(Date.now() - start), 100);
    const start = Date.now();
    t(); // runs at 0
    vi.advanceTimersByTime(10);
    t(); // trailing, runs at 100
    vi.advanceTimersByTime(100);
    t(); // lodash would run this right away at 110; calmfn waits until 200
    expect(at).toEqual([0, 100]);
    vi.advanceTimersByTime(89);
    expect(at).toEqual([0, 100]);
    vi.advanceTimersByTime(1);
    expect(at).toEqual([0, 100, 200]);
    vi.advanceTimersByTime(500);
    t(); // long quiet period: runs right away again
    expect(at).toEqual([0, 100, 200, 700]);
  });

  it('after a flush, the next call waits for the next slot', () => {
    const at: number[] = [];
    const t = throttle(() => at.push(Date.now() - start), 100);
    const start = Date.now();
    t();
    t();
    vi.advanceTimersByTime(30);
    t.flush(); // runs at 30
    vi.advanceTimersByTime(10);
    t(); // 40: too soon, runs at 130
    expect(at).toEqual([0, 30]);
    vi.advanceTimersByTime(90);
    expect(at).toEqual([0, 30, 130]);
  });

  it('leading: false waits for the end of the first wait', () => {
    const fn = vi.fn();
    const t = throttle(fn, 100, { leading: false });
    t(1);
    t(2);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(100);
    expect(fn.mock.calls).toEqual([[2]]);
  });

  it('trailing: false drops calls made during the wait', () => {
    const fn = vi.fn();
    const t = throttle(fn, 100, { trailing: false });
    t(1);
    t(2);
    vi.advanceTimersByTime(100);
    expect(fn.mock.calls).toEqual([[1]]);
    t(3);
    expect(fn.mock.calls).toEqual([[1], [3]]);
  });

  it('trailing: false under a continuous stream runs once per wait', () => {
    const fn = vi.fn();
    const t = throttle(fn, 100, { trailing: false });
    for (let ms = 0; ms < 500; ms += 10) {
      t(ms);
      vi.advanceTimersByTime(10);
    }
    expect(fn.mock.calls.map((c) => c[0])).toEqual([0, 100, 200, 300, 400]);
  });

  it('wait 0 calls on every call', () => {
    const fn = vi.fn();
    const t = throttle(fn, 0);
    t(1);
    t(2);
    t(3);
    expect(fn.mock.calls).toEqual([[1], [2], [3]]);
  });

  it('forwards `this`', () => {
    const obj = {
      n: 5,
      t: throttle(function (this: { n: number }, x: number) {
        return this.n + x;
      }, 10),
    };
    expect(obj.t(1)).toBe(6);
  });

  it('supports cancel, flush and pending', () => {
    const fn = vi.fn((x: number) => x);
    const t = throttle(fn, 100);
    t(1);
    t(2);
    expect(t.pending()).toBe(true);
    expect(t.flush()).toBe(2);
    expect(fn.mock.calls).toEqual([[1], [2]]);
    expect(t.pending()).toBe(false);
    t(3); // within wait of the flushed call: scheduled
    expect(t.pending()).toBe(true);
    t(4);
    t.cancel();
    vi.advanceTimersByTime(1000);
    expect(fn.mock.calls).toEqual([[1], [2]]);
    t(5); // cancel resets: runs right away
    expect(fn.mock.calls).toEqual([[1], [2], [5]]);
  });

  it('supports signal', () => {
    const fn = vi.fn();
    const ac = new AbortController();
    const t = throttle(fn, 100, { signal: ac.signal });
    t(1);
    t(2);
    ac.abort();
    vi.advanceTimersByTime(1000);
    t(3);
    expect(fn.mock.calls).toEqual([[1]]);
  });
});
