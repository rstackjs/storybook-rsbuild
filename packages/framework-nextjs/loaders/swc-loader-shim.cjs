/**
 * Wraps `next-swc-loader` without forwarding its `pitch` export:
 * `next-swc-loader`'s pitch reads files from disk, which fails on Storybook's
 * in-memory virtual entries (`storybook-config-entry.js`, etc.).
 *
 * Resolves `next/dist/build/webpack/loaders/next-swc-loader` rooted at the
 * consumer project directory (`options.rootDir || this.rootContext`).
 */
const { createRequire } = require('node:module')
const { join } = require('node:path')

const loaderCache = new Map()

function loadNextSwcLoader(projectDir) {
  const key = projectDir || ''
  if (loaderCache.has(key)) return loaderCache.get(key)

  let mod
  if (projectDir) {
    try {
      mod = createRequire(join(projectDir, 'package.json'))(
        'next/dist/build/webpack/loaders/next-swc-loader',
      )
    } catch {
      mod = require('next/dist/build/webpack/loaders/next-swc-loader')
    }
  } else {
    mod = require('next/dist/build/webpack/loaders/next-swc-loader')
  }

  const impl = mod.default || mod
  loaderCache.set(key, impl)
  return impl
}

module.exports = function swcLoaderShim(...args) {
  const rawOptions =
    typeof this.getOptions === 'function' ? this.getOptions() : undefined
  const projectDir = rawOptions?.rootDir || this.rootContext
  return loadNextSwcLoader(projectDir).apply(this, args)
}

// Match `next-swc-loader` (`export const raw = true`) so Rspack passes Buffers
// directly; `pitch` is intentionally left undefined.
module.exports.raw = true
