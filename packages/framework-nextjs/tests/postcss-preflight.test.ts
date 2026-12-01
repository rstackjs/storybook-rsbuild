import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'rstack/test'
import {
  checkPostcssConfig,
  extractStringPluginNames,
  findPostcssConfig,
} from '../src/utils/postcss-preflight'

describe('extractStringPluginNames', () => {
  it('extracts string and tuple plugin names from config objects', () => {
    expect(
      extractStringPluginNames({
        plugins: ['@tailwindcss/postcss', ['autoprefixer', {}]],
      }),
    ).toEqual(['@tailwindcss/postcss', 'autoprefixer'])
    expect(
      extractStringPluginNames({ plugins: { '@tailwindcss/postcss': {} } }),
    ).toEqual([])
    expect(
      extractStringPluginNames({
        plugins: [() => ({ postcssPlugin: 'custom' })],
      }),
    ).toEqual([])
    expect(extractStringPluginNames(null)).toEqual([])
  })
})

describe('checkPostcssConfig & findPostcssConfig', () => {
  const tempDirs: string[] = []
  const makeDir = () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-postcss-preflight-'))
    tempDirs.push(dir)
    return dir
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  it('throws an actionable error for postcss.config.mjs array-of-strings and does NOT mutate disk', async () => {
    const dir = makeDir()
    const configPath = join(dir, 'postcss.config.mjs')
    const original = `const config = {\n  plugins: ['@tailwindcss/postcss'],\n}\nexport default config\n`
    writeFileSync(configPath, original)

    await expect(checkPostcssConfig(dir)).rejects.toThrow(
      /Unsupported PostCSS config/,
    )
    try {
      await checkPostcssConfig(dir)
    } catch (err) {
      const msg = (err as Error).message
      expect(msg).toContain(configPath)
      expect(msg).toContain("'@tailwindcss/postcss': {}")
      expect(msg).toContain('export default {')
      expect(msg).toContain('#postcss--tailwind-css')
    }

    // Strictly read-only: file contents and directory entries untouched
    expect(readFileSync(configPath, 'utf8')).toBe(original)
    expect(readdirSync(dir)).toEqual(['postcss.config.mjs'])
  })

  it('detects dynamic spreads, conditionals, and function exports accurately', async () => {
    const spreadDir = makeDir()
    writeFileSync(
      join(spreadDir, 'postcss.config.mjs'),
      `const extra = ['cssnano']\nexport default {\n  plugins: ['@tailwindcss/postcss', ...extra].filter(Boolean),\n}\n`,
    )
    await expect(checkPostcssConfig(spreadDir)).rejects.toThrow(
      /'@tailwindcss\/postcss', 'cssnano'/,
    )

    const fnDir = makeDir()
    writeFileSync(
      join(fnDir, 'postcss.config.mjs'),
      `export default ({ env }) => ({\n  plugins: env === 'production' ? ['@tailwindcss/postcss', 'cssnano'] : ['@tailwindcss/postcss'],\n})\n`,
    )
    await expect(
      checkPostcssConfig(fnDir, { env: 'production' }),
    ).rejects.toThrow(/'@tailwindcss\/postcss', 'cssnano'/)
  })

  it('formats module.exports fix for .cjs configs and handles .ts configs', async () => {
    const cjsDir = makeDir()
    writeFileSync(
      join(cjsDir, 'postcss.config.cjs'),
      `module.exports = { plugins: ['tailwindcss', ['autoprefixer', {}]] }\n`,
    )
    await expect(checkPostcssConfig(cjsDir)).rejects.toThrow(
      /module\.exports = \{/,
    )

    const tsDir = makeDir()
    writeFileSync(
      join(tsDir, 'postcss.config.ts'),
      `const plugins: string[] = ['@tailwindcss/postcss']\nexport default { plugins }\n`,
    )
    await expect(checkPostcssConfig(tsDir)).rejects.toThrow(
      /@tailwindcss\/postcss/,
    )
  })

  it('checks .postcssrc.json and package.json#postcss', async () => {
    const jsonDir = makeDir()
    writeFileSync(
      join(jsonDir, '.postcssrc.json'),
      JSON.stringify({ plugins: ['@tailwindcss/postcss'] }),
    )
    await expect(checkPostcssConfig(jsonDir)).rejects.toThrow(
      /@tailwindcss\/postcss/,
    )

    const pkgDir = makeDir()
    writeFileSync(
      join(pkgDir, 'package.json'),
      JSON.stringify({
        name: 'app',
        postcss: { plugins: ['tailwindcss'] },
      }),
    )
    await expect(checkPostcssConfig(pkgDir)).rejects.toThrow(/"postcss"/)
  })

  it('passes for object syntax, array of plugin functions, unrelated inner objects, regex literals, and missing config', async () => {
    const objDir = makeDir()
    writeFileSync(
      join(objDir, 'postcss.config.mjs'),
      `const ignored = { plugins: ['not-postcss'] }\nconst re = /\\//\nexport default {\n  plugins: { '@tailwindcss/postcss': {} },\n}\nvoid ignored; void re\n`,
    )
    await expect(checkPostcssConfig(objDir)).resolves.toBeUndefined()

    const fnPluginsDir = makeDir()
    writeFileSync(
      join(fnPluginsDir, 'postcss.config.cjs'),
      `const myPlugin = () => ({ postcssPlugin: 'my-plugin' })\nmodule.exports = { plugins: [myPlugin()] }\n`,
    )
    await expect(checkPostcssConfig(fnPluginsDir)).resolves.toBeUndefined()

    const emptyDir = makeDir()
    await expect(checkPostcssConfig(emptyDir)).resolves.toBeUndefined()
  })

  it('walks upward to detect parent PostCSS configs from a nested configDir', async () => {
    const root = makeDir()
    const nested = join(root, '.storybook')
    mkdirSync(nested, { recursive: true })
    const configPath = join(root, 'postcss.config.mjs')
    writeFileSync(
      configPath,
      `export default { plugins: ['@tailwindcss/postcss'] }\n`,
    )
    expect(findPostcssConfig(nested)).toBe(configPath)
    await expect(checkPostcssConfig(nested)).rejects.toThrow(configPath)
  })
})
