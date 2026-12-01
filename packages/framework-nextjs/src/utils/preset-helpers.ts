/**
 * Pure helpers kept separate from `preset.ts` because `preset.ts` resolves
 * builder/loader paths at module load via `import.meta.resolve`.
 */

import { builtinModules } from 'node:module'

/* -------------------------------------------------------------------------- */
/* Alias layering                                                             */
/* -------------------------------------------------------------------------- */

function stripExactMatchMarker(key: string): string {
  return key.endsWith('$') ? key.slice(0, -1) : key
}

const BLOCKED_REACT_ALIASES = ['react', 'react-dom', 'react-server-dom-webpack']

export function filterNextAliases(
  alias: Record<string, string | string[] | false>,
): Record<string, string | string[] | false> {
  const filtered: Record<string, string | string[] | false> = {}
  for (const [key, value] of Object.entries(alias)) {
    const bare = stripExactMatchMarker(key)
    if (
      BLOCKED_REACT_ALIASES.some((b) => bare === b || bare.startsWith(`${b}/`))
    ) {
      continue
    }
    filtered[key] = value
  }
  return filtered
}

const PROTECTED_NEXT_EXACT_ALIASES = new Set([
  'next/image',
  'next/legacy/image',
  'next/headers',
  'next/navigation',
  'next/router',
  'next/cache',
  'next/link',
])

/**
 * Framework-owned alias keys whose resolution must stay owned by Storybook
 * mocks / singletons (`next/image`, `next/legacy/image`, `next/headers`,
 * `next/navigation`, `next/router`, `next/cache`, `next/link`, and
 * `styled-jsx` / `styled-jsx/*`).
 */
export function isProtectedFrameworkAliasKey(key: string): boolean {
  const bare = stripExactMatchMarker(key)
  return (
    PROTECTED_NEXT_EXACT_ALIASES.has(bare) ||
    bare === 'styled-jsx' ||
    bare.startsWith('styled-jsx/')
  )
}

export type AliasMap = Record<string, string | string[] | false>

/**
 * Assemble `resolve.alias` with framework overrides spread FIRST so insertion
 * order keeps mocks and singletons ahead, while stripping React/RSC and
 * protected keys from Next.js base aliases.
 */
export function buildAliasLayers(
  base: AliasMap,
  overrides: AliasMap,
): AliasMap {
  const filteredBase = filterNextAliases(base)
  for (const key of Object.keys(filteredBase)) {
    if (isProtectedFrameworkAliasKey(key)) {
      delete filteredBase[key]
    }
  }
  return { ...overrides, ...filteredBase }
}

/* -------------------------------------------------------------------------- */
/* transpilePackages                                                          */
/* -------------------------------------------------------------------------- */

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Build a `source.include` matcher for a package listed in
 * `nextConfig.transpilePackages` so Rsbuild's JS rule transpiles it even when
 * resolved through `node_modules` (including pnpm `.pnpm/.../node_modules/...`).
 */
export function buildTranspilePackagePattern(pkg: string): RegExp {
  const normalized = escapeRegExp(pkg).replaceAll('/', '[\\\\/]')
  return new RegExp(`[\\\\/]node_modules[\\\\/]${normalized}(?:[\\\\/]|$)`)
}

/* -------------------------------------------------------------------------- */
/* CSS URL handling                                                           */
/* -------------------------------------------------------------------------- */

/**
 * Matches the synthetic `…/next/font/{google,local}/target.css` module that
 * `next-swc` emits for every `next/font/*` call. Anchored on a path separator
 * and scoped to `google`/`local` so unrelated user stylesheets named
 * `target.css` never match.
 */
export const TARGET_CSS_RE =
  /(^|[\\/])next[\\/]font[\\/](?:google|local)[\\/]target\.css$/

/**
 * Root-absolute (`/fonts/x.css`) and scheme-absolute (`https://…`, `data:…`)
 * URLs reference runtime-served assets and should pass through css-loader
 * untouched, matching Next.js's `cssFileResolve`.
 */
export const isRuntimeCssUrl = (url: string): boolean =>
  url.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(url)

/**
 * Merge a runtime-URL passthrough `filter` into a css-loader `url`/`import`
 * option while preserving `false` and composing any existing `filter`.
 */
export const withRuntimeUrlFilter = (
  existing: unknown,
): false | { filter: (url: string, ...rest: any[]) => boolean } => {
  if (existing === false) {
    return false
  }
  const existingObj =
    typeof existing === 'object' && existing !== null
      ? (existing as Record<string, unknown>)
      : {}
  const prevFilter =
    typeof existingObj.filter === 'function'
      ? (existingObj.filter as (url: string, ...rest: any[]) => boolean)
      : undefined

  return {
    ...existingObj,
    filter: (url: string, ...rest: any[]) =>
      !isRuntimeCssUrl(url) && (prevFilter ? prevFilter(url, ...rest) : true),
  }
}

/* -------------------------------------------------------------------------- */
/* Module rule factories                                                      */
/* -------------------------------------------------------------------------- */

/**
 * Routes `next/font`'s synthetic `target.css` to our JS-emitting font loader.
 */
export function makeFontRule(loaderPath: string, projectDir: string) {
  return {
    test: TARGET_CSS_RE,
    loader: loaderPath,
    options: { projectDir },
    type: 'javascript/auto' as const,
  }
}

/**
 * Anchored matchResource pattern for `optimizePackageImports` requests
 * (`__barrel_optimize__?names=…!=!<pkg>`). Real filesystem paths start with `/`
 * or a drive letter, so anchoring prevents accidental matches on user files.
 */
export const BARREL_OPTIMIZE_RE = /^__barrel_optimize__/

/**
 * Routes `__barrel_optimize__` matchResource requests through the Next.js SWC
 * loader chain so TypeScript barrel modules compile instead of being parsed as
 * raw JS.
 */
export function makeBarrelRule(
  loaderChain: any[] | null,
): { test: RegExp; use: any[] } | null {
  return loaderChain ? { test: BARREL_OPTIMIZE_RE, use: loaderChain } : null
}

/* -------------------------------------------------------------------------- */
/* resolve.fallback merge & node: protocol normalization                      */
/* -------------------------------------------------------------------------- */

type FallbackValue = string | string[] | false | (string | false)[]
export type FallbackMap = Record<string, FallbackValue>

/**
 * Every Node.js builtin mapped to `false`, layered beneath Next.js's browser
 * polyfills so unresolved Node builtins don't break browser bundles.
 */
export const NODE_BUILTINS_FALLBACK: Record<string, false> = Object.fromEntries(
  builtinModules.map((m) => [m, false as const]),
)

/**
 * Normalize a `node:`-prefixed request before Rspack's native `node:` scheme
 * handler runs:
 * - known builtin (`node:path`) → bare specifier (`path`), landing on
 *   `resolve.fallback`;
 * - `node:`-only builtin without a bare counterpart (`node:sqlite`, `node:test`)
 *   → `emptyModule`;
 * - non-`node:` request → unchanged.
 */
export const resolveNodeProtocolRequest = (
  request: string,
  emptyModule: string,
): string => {
  if (!request.startsWith('node:')) return request
  const bare = request.slice('node:'.length)
  return bare in NODE_BUILTINS_FALLBACK ? bare : emptyModule
}

/**
 * Layer `resolve.fallback` in precedence order:
 *   1. `builtinFloor`    every Node builtin → `false`
 *   2. `rsbuildFallback` Rsbuild defaults / user `tools.rspack` entries
 *   3. `nextFallback`    Next.js polyfills applied only where the current value
 *      is `false` or `undefined` (restoring polyfills like `stream-browserify`
 *      while respecting explicit non-`false` overrides).
 */
export function mergeFallback(
  builtinFloor: FallbackMap,
  rsbuildFallback: FallbackMap | undefined,
  nextFallback: FallbackMap,
): FallbackMap {
  const fallback: FallbackMap = { ...builtinFloor, ...rsbuildFallback }
  for (const [k, v] of Object.entries(nextFallback)) {
    if (fallback[k] === false || fallback[k] === undefined) {
      fallback[k] = v
    }
  }
  return fallback
}

/* -------------------------------------------------------------------------- */
/* Scoped warning filter                                                      */
/* -------------------------------------------------------------------------- */

const NEXT_COMPILED_RE = /next[\\/]dist[\\/]compiled/
const MOCKED_GLOBAL_WARNING_RE =
  /(has been used, it will be mocked|is used and has been mocked)/

/**
 * Suppresses Rspack's mocked `__dirname` parse warnings exclusively for
 * Next.js's vendored `next/dist/compiled/*` browser polyfills (such as
 * `buffer` and `process`), leaving user module warnings untouched.
 */
export function isNextCompiledDirnameWarning(warning: {
  message?: string
  module?: unknown
}): boolean {
  const mod = warning?.module as { resource?: string } | null | undefined
  const resource = typeof mod?.resource === 'string' ? mod.resource : ''
  const message = warning?.message ?? ''
  return (
    NEXT_COMPILED_RE.test(resource) && MOCKED_GLOBAL_WARNING_RE.test(message)
  )
}

/* -------------------------------------------------------------------------- */
/* Style preflight probes (Sass / Less)                                       */
/* -------------------------------------------------------------------------- */

function matchesLoader(entry: unknown, loaderSubstr: string): boolean {
  if (typeof entry === 'string') return entry.includes(loaderSubstr)
  if (entry && typeof entry === 'object' && 'loader' in entry) {
    const loader = (entry as { loader?: unknown }).loader
    return typeof loader === 'string' && loader.includes(loaderSubstr)
  }
  return false
}

function rulesHandleStyle(
  rules: unknown,
  sample: string,
  loaderSubstr: string,
): boolean {
  if (!Array.isArray(rules)) return false
  return rules.some((rule: any) => {
    if (!rule || typeof rule !== 'object') return false
    if (rule.test instanceof RegExp && rule.test.test(sample)) return true
    const uses = Array.isArray(rule.use) ? rule.use : rule.use ? [rule.use] : []
    if (
      uses.some((u: unknown) => matchesLoader(u, loaderSubstr)) ||
      matchesLoader(rule.loader, loaderSubstr)
    ) {
      return true
    }
    return (
      rulesHandleStyle(rule.oneOf, sample, loaderSubstr) ||
      rulesHandleStyle(rule.rules, sample, loaderSubstr)
    )
  })
}

export function rulesHandleSass(rules: unknown): boolean {
  return rulesHandleStyle(rules, 'a.scss', 'sass-loader')
}

export function rulesHandleLess(rules: unknown): boolean {
  return rulesHandleStyle(rules, 'a.less', 'less-loader')
}
