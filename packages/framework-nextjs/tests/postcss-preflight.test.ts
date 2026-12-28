import {
  existsSync,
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
  extractStringPluginEntries,
  findPostcssConfig,
  findWorkspaceRoot,
} from '../src/utils/postcss-preflight'

describe('extractStringPluginEntries', () => {
  it('extracts string and tuple plugin entries while preserving tuple options', () => {
    expect(
      extractStringPluginEntries({
        plugins: [
          '@tailwindcss/postcss',
          ['postcss-preset-env', { stage: 3, features: { nesting: true } }],
          ['autoprefixer'],
        ],
      }),
    ).toEqual([
      { name: '@tailwindcss/postcss', options: {} },
      {
        name: 'postcss-preset-env',
        options: { stage: 3, features: { nesting: true } },
      },
      { name: 'autoprefixer', options: {} },
    ])
    expect(
      extractStringPluginEntries({ plugins: { '@tailwindcss/postcss': {} } }),
    ).toEqual([])
    expect(
      extractStringPluginEntries({
        plugins: [() => ({ postcssPlugin: 'custom' })],
      }),
    ).toEqual([])
    expect(extractStringPluginEntries(null)).toEqual([])
  })
})

describe('checkPostcssConfig, findPostcssConfig, and findWorkspaceRoot', () => {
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

  it('preserves tuple plugin options in the suggested fix snippet', async () => {
    const dir = makeDir()
    writeFileSync(
      join(dir, 'postcss.config.mjs'),
      `export default {\n  plugins: [['postcss-preset-env', { stage: 3 }], '@tailwindcss/postcss'],\n}\n`,
    )

    try {
      await checkPostcssConfig(dir)
      throw new Error('expected checkPostcssConfig to throw')
    } catch (err) {
      const msg = (err as Error).message
      expect(msg).toContain("'postcss-preset-env': {")
      expect(msg).toContain('"stage": 3')
      expect(msg).toContain("'@tailwindcss/postcss': {},")
    }
  })

  it('detects immutable const spreads, conditionals, and function exports statically without executing user code', async () => {
    const spreadDir = makeDir()
    const spreadMarker = join(spreadDir, 'spread-ran.txt')
    writeFileSync(
      join(spreadDir, 'postcss.config.mjs'),
      `import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(spreadMarker)}, 'ran')
const extra = ['cssnano']
export default {
  plugins: ['@tailwindcss/postcss', ...extra],
}
`,
    )
    await expect(checkPostcssConfig(spreadDir)).rejects.toThrow(
      /'@tailwindcss\/postcss', 'cssnano'/,
    )
    expect(existsSync(spreadMarker)).toBe(false)

    const fnDir = makeDir()
    const fnMarker = join(fnDir, 'fn-ran.txt')
    writeFileSync(
      join(fnDir, 'postcss.config.mjs'),
      `import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(fnMarker)}, 'ran')
export default ({ env }) => ({
  plugins: env === 'production' ? ['@tailwindcss/postcss', 'cssnano'] : ['@tailwindcss/postcss'],
})
`,
    )
    await expect(checkPostcssConfig(fnDir)).rejects.toThrow(
      /'@tailwindcss\/postcss', 'cssnano'/,
    )
    expect(existsSync(fnMarker)).toBe(false)
  })

  it('formats module.exports fix for .cjs configs and handles .ts configs', async () => {
    const cjsDir = makeDir()
    writeFileSync(
      join(cjsDir, 'postcss.config.cjs'),
      `module.exports = { plugins: ['tailwindcss', ['autoprefixer', { grid: true }]] }\n`,
    )
    try {
      await checkPostcssConfig(cjsDir)
      throw new Error('expected throw')
    } catch (err) {
      const msg = (err as Error).message
      expect(msg).toContain('module.exports = {')
      expect(msg).toContain('"grid": true')
    }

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
      JSON.stringify({
        plugins: [['postcss-preset-env', { stage: 2 }]],
      }),
    )
    await expect(checkPostcssConfig(jsonDir)).rejects.toThrow(/"stage": 2/)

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

  it('never executes valid JS/TS object, comment-bearing, or conditional function configs', async () => {
    const objDir = makeDir()
    const objMarker = join(objDir, 'executed.txt')
    writeFileSync(
      join(objDir, 'postcss.config.mjs'),
      `/* \${ROOT} */
import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(objMarker)}, 'ran')
export default {
  content: ['./src/**/*.{js,ts,jsx,tsx}'],
  plugins: { '@tailwindcss/postcss': {} },
}
`,
    )
    await expect(checkPostcssConfig(objDir)).resolves.toBeUndefined()
    expect(existsSync(objMarker)).toBe(false)

    const fnDir = makeDir()
    const fnMarker = join(fnDir, 'fn-executed.txt')
    writeFileSync(
      join(fnDir, 'postcss.config.mjs'),
      `import { writeFileSync } from 'node:fs'
writeFileSync(${JSON.stringify(fnMarker)}, 'ran')
export default (ctx) => ({
  plugins: ctx.file ? ['tailwindcss'] : {},
})
`,
    )
    await expect(checkPostcssConfig(fnDir)).resolves.toBeUndefined()
    expect(existsSync(fnMarker)).toBe(false)

    // Dynamic/obfuscated expression is not executed or false-rejected
    const dynDir = makeDir()
    writeFileSync(
      join(dynDir, 'postcss.config.mjs'),
      `export default { plugins: 'a,b'.split(',') }\n`,
    )
    await expect(checkPostcssConfig(dynDir)).resolves.toBeUndefined()

    // Soundness checks: never false-positive on call expressions (.filter),
    // mutable `let` reassignments, later object spreads, or post-declaration mutations
    const soundCases = [
      `export default (ctx) => ({ plugins: ['tailwindcss'].filter(() => Boolean(ctx.file)) })\n`,
      `let plugins = ['tailwindcss']\nplugins = {}\nexport default { plugins }\n`,
      `export default { plugins: ['tailwindcss'], ...{ plugins: {} } }\n`,
      `const config = { plugins: ['tailwindcss'] }\nconfig.plugins = {}\nexport default config\n`,
      `const config = { plugins: ['tailwindcss'] }\nObject.assign(config, { plugins: {} })\nexport default config\n`,
    ]
    for (const source of soundCases) {
      const dir = makeDir()
      writeFileSync(join(dir, 'postcss.config.mjs'), source)
      await expect(checkPostcssConfig(dir)).resolves.toBeUndefined()
    }
  })

  it('statically detects YAML array-of-strings and flow-sequence tuple shorthand while allowing valid YAML object syntax', async () => {
    const badYamlDir = makeDir()
    writeFileSync(
      join(badYamlDir, '.postcssrc.yaml'),
      `plugins:\n  - '@tailwindcss/postcss'\n  - autoprefixer\n`,
    )
    await expect(checkPostcssConfig(badYamlDir)).rejects.toThrow(
      /'@tailwindcss\/postcss', 'autoprefixer'/,
    )

    const tupleYamlDir = makeDir()
    writeFileSync(
      join(tupleYamlDir, '.postcssrc.yaml'),
      `plugins:\n  - [cssnano, {stage: 3}]\n`,
    )
    try {
      await checkPostcssConfig(tupleYamlDir)
      throw new Error('expected YAML flow-sequence tuple to throw')
    } catch (err) {
      const msg = (err as Error).message
      expect(msg).toContain("'cssnano'")
      expect(msg).toContain('"stage": 3')
    }

    const goodYamlDir = makeDir()
    writeFileSync(
      join(goodYamlDir, '.postcssrc.yaml'),
      `plugins:\n  '@tailwindcss/postcss': {}\n`,
    )
    await expect(checkPostcssConfig(goodYamlDir)).resolves.toBeUndefined()
  })

  it('skips empty or whitespace-only PostCSS config files matching lilconfig', async () => {
    const dir = makeDir()
    writeFileSync(join(dir, '.postcssrc'), '   \n\t  ')
    const realConfig = join(dir, 'postcss.config.mjs')
    writeFileSync(
      realConfig,
      `export default { plugins: ['@tailwindcss/postcss'] }\n`,
    )
    expect(findPostcssConfig(dir)).toBe(realConfig)
    await expect(checkPostcssConfig(dir)).rejects.toThrow(realConfig)
  })

  it('matches Rsbuild config precedence (YAML and TS before JS)', async () => {
    const yamlDir = makeDir()
    writeFileSync(join(yamlDir, '.postcssrc.yaml'), 'plugins: {}\n')
    writeFileSync(
      join(yamlDir, 'postcss.config.js'),
      `module.exports = { plugins: ['@tailwindcss/postcss'] }\n`,
    )
    expect(findPostcssConfig(yamlDir)).toBe(join(yamlDir, '.postcssrc.yaml'))
    await expect(checkPostcssConfig(yamlDir)).resolves.toBeUndefined()

    const tsDir = makeDir()
    writeFileSync(
      join(tsDir, 'postcss.config.ts'),
      `export default { plugins: { '@tailwindcss/postcss': {} } }\n`,
    )
    writeFileSync(
      join(tsDir, 'postcss.config.js'),
      `module.exports = { plugins: ['@tailwindcss/postcss'] }\n`,
    )
    expect(findPostcssConfig(tsDir)).toBe(join(tsDir, 'postcss.config.ts'))
    await expect(checkPostcssConfig(tsDir)).resolves.toBeUndefined()
  })

  it('stops at the workspace root boundary (never scans above pnpm-workspace.yaml or standalone package.json)', async () => {
    const outer = makeDir()
    writeFileSync(
      join(outer, 'postcss.config.mjs'),
      `export default { plugins: ['@tailwindcss/postcss'] }\n`,
    )

    // Monorepo workspace boundary via pnpm-workspace.yaml
    const repo = join(outer, 'repo')
    const app = join(repo, 'apps/web')
    mkdirSync(app, { recursive: true })
    writeFileSync(join(repo, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n')
    writeFileSync(join(app, 'package.json'), '{"name":"web"}\n')

    expect(findWorkspaceRoot(app)).toBe(repo)
    expect(findPostcssConfig(app)).toBeNull()
    await expect(checkPostcssConfig(app)).resolves.toBeUndefined()

    // Config inside workspace root IS found from sub-app
    const repoPostcss = join(repo, 'postcss.config.mjs')
    writeFileSync(
      repoPostcss,
      `export default { plugins: ['@tailwindcss/postcss'] }\n`,
    )
    expect(findPostcssConfig(app)).toBe(repoPostcss)
    await expect(checkPostcssConfig(app)).rejects.toThrow(repoPostcss)

    // Standalone package (nearest package.json without workspaces) stops at its own dir
    const standalone = join(outer, 'standalone')
    mkdirSync(standalone, { recursive: true })
    writeFileSync(join(standalone, 'package.json'), '{"name":"standalone"}\n')
    expect(findWorkspaceRoot(standalone)).toBe(standalone)
    expect(findPostcssConfig(standalone)).toBeNull()
  })
})
