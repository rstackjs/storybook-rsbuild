/**
 * Wrap a mutable request-API mock adapter in a stable, React 19 `use()`-compatible
 * fulfilled Promise (`status: 'fulfilled'`, `value: adapter`) while also
 * forwarding synchronous adapter properties & spies directly so both Next.js 16
 * async callers (`await headers()` / `React.use(headers())`) and synchronous
 * story/test setup (`headers().set(...)`) operate on the exact same adapter.
 */
export function createFulfilledAdapterPromise<T extends object>(
  adapter: T,
): Promise<T> & T {
  const promise = Object.assign(Promise.resolve(adapter), {
    status: 'fulfilled' as const,
    value: adapter,
  })

  return new Proxy(promise, {
    get(target, prop) {
      if (prop in target) {
        const value = Reflect.get(target, prop, target)
        return typeof value === 'function' ? value.bind(target) : value
      }
      const value = Reflect.get(adapter, prop, adapter)
      if (typeof value === 'function' && !('mock' in value)) {
        return value.bind(adapter)
      }
      return value
    },
    has(target, prop) {
      return prop in target || prop in adapter
    },
  }) as unknown as Promise<T> & T
}
