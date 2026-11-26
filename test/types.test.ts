import { describe, expectTypeOf, it } from 'vitest';
import { debounce, debounceAsync, throttle, throttleAsync, type Debounced, type DebouncedAsync } from '../src/index';

describe('types', () => {
  it('debounce and throttle keep the parameter list', () => {
    const d = debounce((id: number, name?: string) => `${id}${name}`, 10);
    expectTypeOf(d).parameters.toEqualTypeOf<[id: number, name?: string]>();
    expectTypeOf(d).returns.toEqualTypeOf<string | undefined>();
    expectTypeOf(d.flush).returns.toEqualTypeOf<string | undefined>();
    expectTypeOf(d.cancel).returns.toBeVoid();
    expectTypeOf(d.pending).returns.toBeBoolean();
    expectTypeOf(d).toEqualTypeOf<Debounced<(id: number, name?: string) => string>>();

    const t = throttle((e: { x: number }) => e.x, 10);
    expectTypeOf(t).parameters.toEqualTypeOf<[e: { x: number }]>();
    expectTypeOf(t).returns.toEqualTypeOf<number | undefined>();

    // Type errors only; never run.
    const _check = () => {
      // @ts-expect-error wrong argument type
      d('1');
      // @ts-expect-error missing argument
      t();
    };
    void _check;
  });

  it('keeps a declared `this` type', () => {
    const obj = {
      n: 1,
      d: debounce(function (this: { n: number }, x: number) {
        return this.n + x;
      }, 10),
    };
    expectTypeOf(obj.d).thisParameter.toEqualTypeOf<{ n: number }>();
    const _check = () => {
      obj.d(1);
      const loose = obj.d;
      // @ts-expect-error called without the right `this`
      loose(1);
    };
    void _check;
  });

  it('async variants return promises of the awaited result', () => {
    const search = debounceAsync(async (q: string) => [q.length], 10);
    expectTypeOf(search).parameters.toEqualTypeOf<[q: string]>();
    expectTypeOf(search).returns.toEqualTypeOf<Promise<number[]>>();
    expectTypeOf(search.flush).returns.toEqualTypeOf<Promise<number[] | undefined>>();
    expectTypeOf(search.cancel).parameters.toEqualTypeOf<[reason?: unknown]>();

    const t = throttleAsync((n: number) => n * 2, 10);
    expectTypeOf(t).returns.toEqualTypeOf<Promise<number>>();
    expectTypeOf(t).toEqualTypeOf<DebouncedAsync<(n: number) => number>>();
  });

  it('works with functions that take no arguments or return void', () => {
    const d = debounce(() => {}, 10);
    expectTypeOf(d).parameters.toEqualTypeOf<[]>();
    expectTypeOf(d).returns.toEqualTypeOf<void | undefined>();
    // the result can be used as an event listener
    const listener: (e: Event) => void = throttle((_e: Event) => {}, 10);
    expectTypeOf(listener).toBeFunction();
  });

  it('options are checked', () => {
    // @ts-expect-error throttle has no maxWait
    throttle(() => {}, 10, { maxWait: 5 });
    // @ts-expect-error leading must be a boolean
    debounce(() => {}, 10, { leading: 'yes' });
  });
});
