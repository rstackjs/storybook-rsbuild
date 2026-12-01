import { existsSync, readFileSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import { importModule } from 'storybook/internal/common'

const POSTCSS_DOCS_URL =
  'https://storybook.rsbuild.rs/guide/framework/nextjs#postcss--tailwind-css'

/**
 * Search order matching `postcss-load-config` (`lilconfig`).
 */
const POSTCSS_CONFIG_FILES = [
  'package.json',
  '.postcssrc',
  '.postcssrc.json',
  '.postcssrc.js',
  '.postcssrc.cjs',
  '.postcssrc.mjs',
  '.postcssrc.ts',
  '.postcssrc.mts',
  '.postcssrc.cts',
  'postcss.config.js',
  'postcss.config.cjs',
  'postcss.config.mjs',
  'postcss.config.ts',
  'postcss.config.mts',
  'postcss.config.cts',
] as const

const JSON_CONFIG_FILES = new Set([
  'package.json',
  '.postcssrc',
  '.postcssrc.json',
])
const CJS_EXTENSIONS = new Set(['.cjs', '.cts'])

/**
 * Extract Next.js array-of-strings plugin names (`['@tailwindcss/postcss']` or
 * `[['autoprefixer', {}]]`) from a loaded PostCSS config object.
 * Plugin functions/objects (standard PostCSS array form) are ignored.
 */
export function extractStringPluginNames(config: unknown): string[] {
  if (!config || typeof config !== 'object') return []
  const plugins = (config as { plugins?: unknown }).plugins
  if (!Array.isArray(plugins)) return []

  const names: string[] = []
  for (const entry of plugins) {
    if (typeof entry === 'string') {
      names.push(entry)
    } else if (Array.isArray(entry) && typeof entry[0] === 'string') {
      names.push(entry[0])
    }
  }
  return [...new Set(names)]
}

/**
 * Locate the nearest PostCSS configuration file walking upward from `startDir`,
 * matching `postcss-load-config`'s search order. Purely read-only.
 */
export function findPostcssConfig(startDir: string): string | null {
  let current = resolve(startDir)

  while (true) {
    for (const filename of POSTCSS_CONFIG_FILES) {
      const candidate = join(current, filename)
      if (!existsSync(candidate)) continue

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

      return candidate
    }

    const parent = dirname(current)
    if (parent === current) return null
    current = parent
  }
}

function formatObjectSyntaxFix(
  configPath: string,
  pluginNames: string[],
): string {
  const fileName = basename(configPath)
  const ext = extname(configPath)
  const entries = pluginNames.map((name) => `    '${name}': {},`).join('\n')

  if (fileName === 'package.json') {
    const jsonEntries = pluginNames
      .map((name) => `      ${JSON.stringify(name)}: {}`)
      .join(',\n')
    return `{\n  "postcss": {\n    "plugins": {\n${jsonEntries}\n    }\n  }\n}`
  }

  if (JSON_CONFIG_FILES.has(fileName)) {
    const jsonEntries = pluginNames
      .map((name) => `    ${JSON.stringify(name)}: {}`)
      .join(',\n')
    return `{\n  "plugins": {\n${jsonEntries}\n  }\n}`
  }

  const exportPrefix = CJS_EXTENSIONS.has(ext)
    ? 'module.exports = {'
    : 'export default {'
  return `${exportPrefix}\n  plugins: {\n${entries}\n  },\n}`
}

async function loadPostcssConfig(
  configPath: string,
  env: string,
): Promise<unknown> {
  const fileName = basename(configPath)
  if (JSON_CONFIG_FILES.has(fileName)) {
    try {
      const parsed = JSON.parse(readFileSync(configPath, 'utf8'))
      return fileName === 'package.json' ? parsed?.postcss : parsed
    } catch {
      // Non-JSON `.postcssrc` (e.g. YAML) — let Rsbuild handle it normally
      return undefined
    }
  }

  try {
    let loaded: unknown = await importModule(configPath, { skipCache: true })
    if (loaded && typeof loaded === 'object' && 'default' in loaded) {
      loaded = (loaded as { default: unknown }).default
    }
    if (typeof loaded === 'function') {
      loaded = await loaded({
        env,
        cwd: dirname(configPath),
        file: {
          dirname: dirname(configPath),
          basename: fileName,
          extname: extname(configPath),
        },
        options: {},
      })
    }
    return loaded
  } catch {
    // Do not mask broken/unusual PostCSS configs — let Rsbuild's loader surface its own error.
    return undefined
  }
}

export interface CheckPostcssConfigOptions {
  extraSearchDirs?: string[]
  env?: string
}

/**
 * Read-only preflight check for PostCSS configs using Next.js's array-of-strings
 * `plugins` shorthand (e.g. `plugins: ['@tailwindcss/postcss']`), which causes
 * Rsbuild's `postcss-load-config` to fail with a cryptic TypeError.
 *
 * Loads the config object directly (without modifying any files on disk) and
 * throws a clear, actionable error showing the detected config path and the
 * copy-pasteable object-syntax replacement.
 */
export async function checkPostcssConfig(
  projectDir: string,
  options: CheckPostcssConfigOptions = {},
): Promise<void> {
  const { extraSearchDirs = [], env = process.env.NODE_ENV ?? 'development' } =
    options
  const checkedFiles = new Set<string>()
  const dirsToSearch = [projectDir, ...extraSearchDirs]

  for (const dir of dirsToSearch) {
    if (!dir) continue
    const configPath = findPostcssConfig(dir)
    if (!configPath || checkedFiles.has(configPath)) continue
    checkedFiles.add(configPath)

    const loaded = await loadPostcssConfig(configPath, env)
    const stringPlugins = extractStringPluginNames(loaded)
    if (stringPlugins.length > 0) {
      const fixSnippet = formatObjectSyntaxFix(configPath, stringPlugins)
      throw new Error(
        `Unsupported PostCSS config syntax in ${configPath}.\n` +
          `Next.js's array-of-strings \`plugins\` shorthand (${stringPlugins.map((p) => `'${p}'`).join(', ')}) ` +
          'is not supported by Rsbuild / postcss-load-config.\n\n' +
          'Switch to object syntax (supported by both Next.js and Rsbuild):\n\n' +
          `${fixSnippet}\n\n` +
          `See ${POSTCSS_DOCS_URL}`,
      )
    }
  }
}
