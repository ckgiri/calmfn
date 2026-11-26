/**
 * calmfn - debounce and throttle with cancel, flush, pending, AbortSignal and promise-returning
 * variants. Debounce follows lodash timing; throttle spaces calls evenly (see README). Zero dependencies.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyFn = (this: any, ...args: any[]) => any;

export interface DebounceOptions {
  /** Call on the leading edge (the first call of a burst). Default `false`. */
  leading?: boolean;
  /** Call on the trailing edge (after `wait` ms without calls). Default `true`. */
  trailing?: boolean;
  /** Call at least once every `maxWait` ms while calls keep coming. Raised to `wait` if smaller. */
  maxWait?: number;
  /** Cancel when this signal aborts. Later calls are ignored (the async versions reject them with `signal.reason`). */
  signal?: AbortSignal;
}

export interface ThrottleOptions {
  /** Call on the leading edge (the first call of a burst). Default `true`. */
  leading?: boolean;
  /** Call once more at the end of the wait if there were calls during it. Default `true`. */
  trailing?: boolean;
  /** Cancel when this signal aborts. Later calls are ignored (the async versions reject them with `signal.reason`). */
  signal?: AbortSignal;
}

interface Controls {
  /** Drop the scheduled call (if any) and reset, so the next call starts fresh. */
  cancel(): void;
  /** `true` if a call to `fn` is scheduled (one that `flush()` would run now). */
  pending(): boolean;
}

/** A debounced or throttled function (see `debounce` / `throttle`). */
export interface Debounced<F extends AnyFn> extends Controls {
  /**
   * Schedules `fn` and returns the result of the most recent call to `fn`
   * (`undefined` until it has been called once).
   */
  (this: ThisParameterType<F>, ...args: Parameters<F>): ReturnType<F> | undefined;
  /** Run the scheduled call now, if there is one. Returns the latest result. */
  flush(): ReturnType<F> | undefined;
}

/** A debounced or throttled function that returns promises (see `debounceAsync` / `throttleAsync`). */
export interface DebouncedAsync<F extends AnyFn> extends Controls {
  /**
   * Schedules `fn` and returns a promise for the result of the call to `fn` that covers this
   * call. Calls that will not lead to a call of `fn` get the latest result instead.
   */
  (this: ThisParameterType<F>, ...args: Parameters<F>): Promise<Awaited<ReturnType<F>>>;
  /** Run the scheduled call now, if there is one. Resolves with the latest result. */
  flush(): Promise<Awaited<ReturnType<F>> | undefined>;
  /**
   * Drop the scheduled call. Promises waiting for it reject with `reason`
   * (default: a `CancelError`).
   */
  cancel(reason?: unknown): void;
}

/** Waiting promises from `debounceAsync` / `throttleAsync` reject with this on `cancel()`. */
export class CancelError extends Error {
  override name = 'CancelError';
  constructor(message = 'calmfn: cancelled') {
    super(message);
  }
}

interface Timing {
  leading: boolean;
  trailing: boolean;
  maxWait: number | undefined;
  signal: AbortSignal | undefined;
  /** Throttle: never call fn twice within `wait` ms (lodash can, right after a trailing call). */
  spaced: boolean;
}

interface Core {
  call(self: unknown, args: unknown[]): unknown;
  cancel(): void;
  flush(): unknown;
  pending(): boolean;
  aborted(): boolean;
  result(): unknown;
}

function checkFn(fn: unknown): void {
  if (typeof fn !== 'function') throw new TypeError('calmfn: expected a function');
}

function checkWait(name: string, value: unknown): number {
  if (typeof value !== 'number' || Number.isNaN(value) || value < 0 || value === Infinity) {
    throw new RangeError(`calmfn: ${name} must be a finite number >= 0, got ${String(value)}`);
  }
  return value;
}

function checkSignal(signal: unknown): AbortSignal | undefined {
  if (signal === undefined) return undefined;
  if (typeof signal !== 'object' || signal === null || typeof (signal as AbortSignal).addEventListener !== 'function' || !('aborted' in signal)) {
    throw new TypeError('calmfn: signal must be an AbortSignal');
  }
  return signal as AbortSignal;
}

function debounceTiming(options: DebounceOptions | undefined, wait: number): Timing {
  const o = options ?? {};
  return {
    leading: o.leading === undefined ? false : !!o.leading,
    trailing: o.trailing === undefined ? true : !!o.trailing,
    maxWait: o.maxWait === undefined ? undefined : Math.max(checkWait('maxWait', o.maxWait), wait),
    signal: checkSignal(o.signal),
    spaced: false,
  };
}

function throttleTiming(options: ThrottleOptions | undefined, wait: number): Timing {
  const o = options ?? {};
  return {
    leading: o.leading === undefined ? true : !!o.leading,
    trailing: o.trailing === undefined ? true : !!o.trailing,
    maxWait: wait,
    signal: checkSignal(o.signal),
    spaced: true,
  };
}

/**
 * The timing engine shared by all four functions. It follows lodash's debounce algorithm, so
 * throttle is a debounce whose maxWait equals wait.
 */
function core(fn: AnyFn, wait: number, t: Timing, onCancel?: () => void): Core {
  const { leading, trailing, maxWait } = t;
  const maxing = maxWait !== undefined;
  let lastArgs: unknown[] | undefined;
  let lastThis: unknown;
  let lastCallTime: number | undefined;
  let lastInvokeTime = 0;
  let lastRealInvoke: number | undefined; // when fn last actually ran
  let timer: ReturnType<typeof setTimeout> | undefined;
  let result: unknown;
  let isAborted = false;

  const invoke = (time: number) => {
    const args = lastArgs!;
    const self = lastThis;
    lastArgs = lastThis = undefined;
    lastInvokeTime = lastRealInvoke = time;
    result = fn.apply(self, args);
    return result;
  };

  const startTimer = (ms: number) => {
    timer = setTimeout(timerExpired, ms);
  };

  const remainingWait = (time: number) => {
    const sinceCall = time - lastCallTime!;
    const sinceInvoke = time - lastInvokeTime;
    const waiting = wait - sinceCall;
    return maxing ? Math.min(waiting, maxWait - sinceInvoke) : waiting;
  };

  const shouldInvoke = (time: number) => {
    if (lastCallTime === undefined) return true;
    const sinceCall = time - lastCallTime;
    const sinceInvoke = time - lastInvokeTime;
    // sinceCall < 0: the system clock went backwards, so start over.
    return sinceCall >= wait || sinceCall < 0 || (maxing && sinceInvoke >= maxWait);
  };

  const leadingEdge = (time: number) => {
    lastInvokeTime = time; // maxWait is counted from the first call of a burst
    startTimer(wait);
    return leading ? invoke(time) : result;
  };

  const trailingEdge = (time: number) => {
    timer = undefined;
    // Only call on the trailing edge if there was a call since the last invocation.
    if (trailing && lastArgs) return invoke(time);
    lastArgs = lastThis = undefined;
    return result;
  };

  function timerExpired() {
    const time = Date.now();
    if (shouldInvoke(time)) {
      trailingEdge(time);
      return;
    }
    // Calls came in while waiting: sleep for the rest of the wait instead of resetting on every call.
    startTimer(remainingWait(time));
  }

  const cancel = () => {
    if (timer !== undefined) clearTimeout(timer);
    lastInvokeTime = 0;
    lastArgs = lastThis = lastCallTime = timer = lastRealInvoke = undefined;
    onCancel?.();
  };

  if (t.signal) {
    const abort = () => {
      isAborted = true;
      cancel();
    };
    if (t.signal.aborted) isAborted = true;
    else t.signal.addEventListener('abort', abort, { once: true });
  }

  return {
    call(self, args) {
      if (isAborted) return result;
      const time = Date.now();
      const isInvoking = shouldInvoke(time);
      lastArgs = args;
      lastThis = self;
      lastCallTime = time;
      if (isInvoking) {
        if (timer === undefined) {
          const sinceRun = lastRealInvoke === undefined ? Infinity : time - lastRealInvoke;
          if (t.spaced && leading && sinceRun >= 0 && sinceRun < wait) {
            // fn ran on a trailing edge less than `wait` ago: this call waits for the next slot.
            lastInvokeTime = lastRealInvoke!;
            startTimer(wait - sinceRun);
            return result;
          }
          return leadingEdge(time);
        }
        if (maxing) {
          // maxWait reached while calls keep coming: call now and start a new wait.
          clearTimeout(timer);
          startTimer(wait);
          return invoke(time);
        }
      }
      if (timer === undefined) startTimer(wait);
      return result;
    },
    cancel,
    flush: () => (timer === undefined ? result : trailingEdge(Date.now())),
    pending: () => timer !== undefined && trailing && lastArgs !== undefined,
    aborted: () => isAborted,
    result: () => result,
  };
}

function makeSync<F extends AnyFn>(fn: F, wait: number, t: Timing): Debounced<F> {
  const c = core(fn, wait, t);
  const debounced = function (this: ThisParameterType<F>, ...args: Parameters<F>) {
    return c.call(this, args) as ReturnType<F> | undefined;
  } as Debounced<F>;
  debounced.cancel = () => c.cancel();
  debounced.flush = () => c.flush() as ReturnType<F> | undefined;
  debounced.pending = () => c.pending();
  return debounced;
}

function makeAsync<F extends AnyFn>(fn: F, wait: number, t: Timing): DebouncedAsync<F> {
  type R = Awaited<ReturnType<F>>;
  if (!t.leading && !t.trailing) {
    throw new TypeError('calmfn: leading and trailing cannot both be false (fn would never be called)');
  }
  // All calls waiting for the next invocation share one promise.
  let batch: { promise: Promise<R>; resolve: (v: R | PromiseLike<R>) => void; reject: (e: unknown) => void } | undefined;
  let invocations = 0;
  let cancelReason: unknown;

  const run = function (this: unknown, ...args: unknown[]): Promise<R> {
    // Detach the batch first, so a call made from inside fn starts a new one.
    const b = batch;
    batch = undefined;
    invocations++;
    let p: Promise<R>;
    try {
      p = Promise.resolve(fn.apply(this, args) as R | PromiseLike<R>);
    } catch (error) {
      p = Promise.reject(error);
    }
    b?.resolve(p);
    return p;
  };

  // A cancelled promise is marked as handled, so callers that ignore it (e.g. event handlers)
  // do not get "unhandled rejection" errors. Callers that await it still see the rejection.
  const rejectHandled = (reason: unknown): Promise<never> => {
    const p = Promise.reject(reason);
    p.catch(() => {});
    return p;
  };

  const c = core(run, wait, t, () => {
    const b = batch;
    batch = undefined;
    if (b) {
      b.promise.catch(() => {});
      b.reject(cancelReason === undefined ? (t.signal?.aborted ? t.signal.reason : new CancelError()) : cancelReason);
    }
  });

  const latest = () => Promise.resolve(c.result() as R | Promise<R>);

  const debounced = function (this: ThisParameterType<F>, ...args: Parameters<F>): Promise<R> {
    if (c.aborted()) return rejectHandled(t.signal!.reason);
    const before = invocations;
    c.call(this, args);
    if (invocations !== before) return c.result() as Promise<R>; // called right away (leading edge)
    if (!t.trailing) return latest(); // this call will never run fn
    if (!batch) {
      let resolve!: (v: R | PromiseLike<R>) => void;
      let reject!: (e: unknown) => void;
      const promise = new Promise<R>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      batch = { promise, resolve, reject };
    }
    return batch.promise;
  } as DebouncedAsync<F>;

  debounced.cancel = (reason?: unknown) => {
    cancelReason = reason;
    try {
      c.cancel();
    } finally {
      cancelReason = undefined;
    }
  };
  debounced.flush = () => {
    c.flush();
    return latest() as Promise<R | undefined>;
  };
  debounced.pending = () => c.pending();
  return debounced;
}

/**
 * Delay calls to `fn` until `wait` ms have passed without another call.
 *
 * ```ts
 * const save = debounce((text: string) => api.save(text), 500)
 * input.addEventListener('input', (e) => save(e.target.value))
 * ```
 *
 * The returned function has `cancel()`, `flush()` and `pending()`.
 */
export function debounce<F extends AnyFn>(fn: F, wait = 0, options?: DebounceOptions): Debounced<F> {
  checkFn(fn);
  checkWait('wait', wait);
  return makeSync(fn, wait, debounceTiming(options, wait));
}

/**
 * Call `fn` at most once every `wait` ms: right away, then once more at the end of the wait
 * with the latest arguments if there were more calls.
 *
 * ```ts
 * const onScroll = throttle(() => updatePosition(), 100)
 * window.addEventListener('scroll', onScroll)
 * ```
 */
export function throttle<F extends AnyFn>(fn: F, wait = 0, options?: ThrottleOptions): Debounced<F> {
  checkFn(fn);
  checkWait('wait', wait);
  return makeSync(fn, wait, throttleTiming(options, wait));
}

/**
 * Like `debounce`, but every call returns a promise for the result of the call to `fn` that
 * covers it. Calls merged into one run of `fn` get the same result.
 *
 * ```ts
 * const search = debounceAsync((q: string) => api.search(q), 300)
 * const results = await search('cal') // resolves when the burst settles
 * ```
 */
export function debounceAsync<F extends AnyFn>(fn: F, wait = 0, options?: DebounceOptions): DebouncedAsync<F> {
  checkFn(fn);
  checkWait('wait', wait);
  return makeAsync(fn, wait, debounceTiming(options, wait));
}

/** Like `throttle`, but every call returns a promise for the result (see `debounceAsync`). */
export function throttleAsync<F extends AnyFn>(fn: F, wait = 0, options?: ThrottleOptions): DebouncedAsync<F> {
  checkFn(fn);
  checkWait('wait', wait);
  return makeAsync(fn, wait, throttleTiming(options, wait));
}
