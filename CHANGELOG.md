# Changelog

All notable changes to this package are documented here. This project follows [Semantic Versioning](https://semver.org/).

## 1.1.0 - Unreleased

Documentation only. No code or behavior changes.

- Rewrote the README: plain wording, a full API reference with options tables, and examples that are checked against the build.
- Fixed type doc comments shown in editors: throttle timing and the `signal` option (async versions reject later calls) are described correctly.

## 1.0.0 - 2026-11-24

First release.

- `debounce(fn, wait, { leading, trailing, maxWait, signal })` with lodash timing.
- `throttle(fn, wait, { leading, trailing, signal })`. Unlike lodash, it never calls `fn` twice within `wait`.
- `cancel()`, `flush()` and `pending()` on every returned function; `this` and the latest arguments are passed through.
- `debounceAsync` / `throttleAsync`: every call returns a promise for the result of the call to `fn` that covers it. `cancel(reason?)` rejects waiting calls (with a `CancelError` by default) without unhandled-rejection warnings.
- `signal` option cancels automatically when an `AbortSignal` aborts.
- TypeScript types keep the parameter list and `this` of the original function.
- ESM + CommonJS, zero dependencies.
