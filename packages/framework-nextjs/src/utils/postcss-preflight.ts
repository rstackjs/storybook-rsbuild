import { readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { importModule } from 'storybook/internal/common'

const POSTCSS_DOCS_URL =
  'https://storybook.rsbuild.rs/guide/framework/nextjs#postcss--tailwind-css'

/**
 * Search order matching Rsbuild's bundled `postcss-load-config@6` (`lilconfig`):
 * JSON -> YAML -> TS -> JS.
 */
const POSTCSS_CONFIG_FILES = [
  'package.json',
  '.postcssrc',
  '.postcssrc.json',
  '.postcssrc.yaml',
  '.postcssrc.yml',
  '.postcssrc.ts',
  '.postcssrc.cts',
  '.postcssrc.mts',
  '.postcssrc.js',
  '.postcssrc.cjs',
  '.postcssrc.mjs',
  'postcss.config.ts',
  'postcss.config.cts',
  'postcss.config.mts',
  'postcss.config.js',
  'postcss.config.cjs',
  'postcss.config.mjs',
] as const

const JSON_CONFIG_FILES = new Set([
  'package.json',
  '.postcssrc',
  '.postcssrc.json',
])
const YAML_EXTENSIONS = new Set(['.yaml', '.yml'])
const CJS_EXTENSIONS = new Set(['.cjs', '.cts'])

export interface StringPluginEntry {
  name: string
  options: unknown
}

function isFileSync(filePath: string): boolean {
  try {
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

/**
 * Mirrors `@rsbuild/core` >= 2.3's `findWorkspaceRoot(root)` so PostCSS
 * preflight stops at the workspace root boundary (note: `@rsbuild/core` 2.2.x
 * did not pass `stopDir` to `postcss-load-config`, falling back to `lilconfig`'s
 * `os.homedir()` stop boundary; stopping at workspace root prevents scanning
 * unrelated ancestor configs outside the workspace).
 */
export function findWorkspaceRoot(root: string): string {
  const start = resolve(root)
  let packageRoot: string | undefined
  let current = start

  while (true) {
    if (
      isFileSync(join(current, 'pnpm-workspace.yaml')) ||
      isFileSync(join(current, 'lerna.json'))
    ) {
      return current
    }

    const packageJson = join(current, 'package.json')
    if (isFileSync(packageJson)) {
      packageRoot ??= current
      try {
        const pkg = JSON.parse(readFileSync(packageJson, 'utf8'))
        if (pkg?.workspaces) return current
      } catch {
        // Ignore malformed package.json while probing workspace root
      }
    }

    const parent = dirname(current)
    if (parent === current) return packageRoot ?? start
    current = parent
  }
}

/**
 * Extract Next.js array-of-strings plugin entries (`['@tailwindcss/postcss']`
 * or `[['postcss-preset-env', { stage: 3 }]]`) from a loaded PostCSS config
 * object, preserving tuple plugin options. Plugin functions/objects are ignored.
 */
export function extractStringPluginEntries(
  config: unknown,
): StringPluginEntry[] {
  if (!config || typeof config !== 'object') return []
  const plugins = (config as { plugins?: unknown }).plugins
  if (!Array.isArray(plugins)) return []

  const seen = new Set<string>()
  const entries: StringPluginEntry[] = []
  for (const entry of plugins) {
    if (typeof entry === 'string') {
      if (!seen.has(entry)) {
        seen.add(entry)
        entries.push({ name: entry, options: {} })
      }
    } else if (Array.isArray(entry) && typeof entry[0] === 'string') {
      const name = entry[0]
      if (!seen.has(name)) {
        seen.add(name)
        entries.push({
          name,
          options: entry.length > 1 && entry[1] !== undefined ? entry[1] : {},
        })
      }
    }
  }
  return entries
}

/**
 * Locate the nearest PostCSS configuration file walking upward from `startDir`,
 * stopping at `stopDir` (defaulting to `findWorkspaceRoot(startDir)` to match
 * Rsbuild's `loadUserPostcssrc`). Purely read-only.
 */
export function findPostcssConfig(
  startDir: string,
  stopDir: string = findWorkspaceRoot(startDir),
): string | null {
  let current = resolve(startDir)
  const resolvedStop = resolve(stopDir)

  while (true) {
    for (const filename of POSTCSS_CONFIG_FILES) {
      const candidate = join(current, filename)
      if (!isFileSync(candidate)) continue

      if (filename === 'package.json') {
        try {
          const pkg = JSON.parse(readFileSync(candidate, 'utf8'))
          if (pkg && typeof pkg === 'object' && pkg.postcss) {
            return candidate
          }
        } catch {
          // Ignore malformed package.json while probing
        }
        continue
      }

      // Match `lilconfig`'s `ignoreEmptySearchPlaces: true` default: skip empty
      // or whitespace-only PostCSS config files and continue searching.
      try {
        if (readFileSync(candidate, 'utf8').trim() === '') {
          continue
        }
      } catch {
        continue
      }

      return candidate
    }

    if (current === resolvedStop) return null
    const parent = dirname(current)
    if (parent === current) return null
    current = parent
  }
}

function formatOptionValue(options: unknown, indent: string): string {
  const serialized = JSON.stringify(options, null, 2)
  if (serialized === undefined) return '{}'
  return serialized.replaceAll('\n', `\n${indent}`)
}

function formatObjectSyntaxFix(
  configPath: string,
  entries: StringPluginEntry[],
): string {
  const fileName = basename(configPath)
  const ext = extname(configPath)

  if (fileName === 'package.json') {
    const jsonEntries = entries
      .map(
        ({ name, options }) =>
          `      ${JSON.stringify(name)}: ${formatOptionValue(options, '      ')}`,
      )
      .join(',\n')
    return `{\n  "postcss": {\n    "plugins": {\n${jsonEntries}\n    }\n  }\n}`
  }

  if (JSON_CONFIG_FILES.has(fileName)) {
    const jsonEntries = entries
      .map(
        ({ name, options }) =>
          `    ${JSON.stringify(name)}: ${formatOptionValue(options, '    ')}`,
      )
      .join(',\n')
    return `{\n  "plugins": {\n${jsonEntries}\n  }\n}`
  }

  const jsEntries = entries
    .map(
      ({ name, options }) =>
        `    '${name}': ${formatOptionValue(options, '    ')},`,
    )
    .join('\n')
  const exportPrefix = CJS_EXTENSIONS.has(ext)
    ? 'module.exports = {'
    : 'export default {'
  return `${exportPrefix}\n  plugins: {\n${jsEntries}\n  },\n}`
}

function stripJsStringsAndComments(source: string): string {
  return source.replace(
    /'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|\/\/[^\n]*|\/\*[\s\S]*?\*\//g,
    (match) => {
      if (match.startsWith('//') || match.startsWith('/*')) return ' '
      if (match === "'plugins'" || match === '"plugins"') return 'plugins'
      return '""'
    },
  )
}

/**
 * Returns true when a JS/TS PostCSS config statically proves `plugins` is only
 * ever written as object-literal syntax (`plugins: { ... }`), avoiding
 * executing valid object configs (including ones with `content: [...]` arrays)
 * twice before Rsbuild loads them.
 */
function isStaticallyObjectPluginsConfig(source: string): boolean {
  if (source.includes('${')) return false
  const stripped = stripJsStringsAndComments(source)

  // No array syntax or external module imports -> cannot emit an array.
  if (!/\[|\bArray\b|\b(?:import|require)\b/.test(stripped)) {
    return true
  }

  // Bail out if config spreads or merges objects dynamically.
  if (/\.\.\.|\bObject\.assign\b/.test(stripped)) {
    return false
  }

  const matches = [...stripped.matchAll(/\bplugins\b/g)]
  if (matches.length === 0) {
    return false
  }

  for (const match of matches) {
    const idx = match.index
    if (idx === undefined) return false
    const before = stripped.slice(0, idx).trimEnd()
    if (before.endsWith('.')) return false
    const after = stripped.slice(idx + match[0].length)
    if (!/^\s*:\s*\{/.test(after)) {
      return false
    }
  }
  return true
}

async function loadPostcssConfig(
  configPath: string,
  env: string | undefined,
): Promise<unknown> {
  const fileName = basename(configPath)
  const ext = extname(configPath)

  if (YAML_EXTENSIONS.has(ext)) {
    // Let Rsbuild's postcss-load-config handle YAML configs without executing JS.
    return undefined
  }

  if (JSON_CONFIG_FILES.has(fileName)) {
    try {
      const parsed = JSON.parse(readFileSync(configPath, 'utf8'))
      return fileName === 'package.json' ? parsed?.postcss : parsed
    } catch {
      // Non-JSON `.postcssrc` (e.g. YAML) — let Rsbuild handle it normally
      return undefined
    }
  }

  // Fast static skip: avoid double-executing valid object-syntax JS/TS configs
  // (including configs that contain unrelated arrays like `content: [...]`).
  try {
    const source = readFileSync(configPath, 'utf8')
    if (isStaticallyObjectPluginsConfig(source)) {
      return undefined
    }
  } catch {
    return undefined
  }

  try {
    let loaded: unknown = await importModule(configPath, { skipCache: true })
    if (loaded && typeof loaded === 'object' && 'default' in loaded) {
      loaded = loaded.default
    }
    if (typeof loaded === 'function') {
      // Match Rsbuild's `postcssrc({}, root, ...)` -> `postcss-load-config`'s
      // `createContext`: pass only real `process.cwd()` and `env`, never
      // fabricated `file`/`options` or `dirname(configPath)` as `cwd`.
      loaded = await loaded({
        cwd: process.cwd(),
        env,
      })
    }
    return loaded
  } catch {
    // Do not mask broken/unusual PostCSS configs — let Rsbuild's loader surface its own error.
    return undefined
  }
}

export interface CheckPostcssConfigOptions {
  env?: string
  stopDir?: string
}

/**
 * Read-only preflight check for PostCSS configs using Next.js's array-of-strings
 * `plugins` shorthand (e.g. `plugins: ['@tailwindcss/postcss']`), which causes
 * Rsbuild's `postcss-load-config` to fail with a cryptic TypeError.
 *
 * Uses the exact same root and workspace boundary as Rsbuild >= 2.3
 * (`findWorkspaceRoot`) so configs outside the workspace or in `.storybook/`
 * are never executed.
 */
export async function checkPostcssConfig(
  searchRoot: string,
  options: CheckPostcssConfigOptions = {},
): Promise<void> {
  if (!searchRoot) return
  const { env = process.env.NODE_ENV, stopDir } = options
  const configPath = findPostcssConfig(searchRoot, stopDir)
  if (!configPath) return

  const loaded = await loadPostcssConfig(configPath, env)
  const stringPlugins = extractStringPluginEntries(loaded)
  if (stringPlugins.length > 0) {
    const fixSnippet = formatObjectSyntaxFix(configPath, stringPlugins)
    throw new Error(
      `Unsupported PostCSS config syntax in ${configPath}.\n` +
        `Next.js's array-of-strings \`plugins\` shorthand (${stringPlugins.map((p) => `'${p.name}'`).join(', ')}) ` +
        'is not supported by Rsbuild / postcss-load-config.\n\n' +
        'Switch to object syntax (supported by both Next.js and Rsbuild):\n\n' +
        `${fixSnippet}\n\n` +
        `See ${POSTCSS_DOCS_URL}`,
    )
  }
}
