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
import { afterEach, describe, expect, it, rs } from 'rstack/test'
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

  it('catches canonical Form B (`const config = {...}; export default config;`) and does NOT mutate disk', async () => {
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

  it('catches Form A/B with tuple options, CJS module.exports, and TS type/satisfies annotations', async () => {
    // Form A with tuple options
    const tupleDir = makeDir()
    writeFileSync(
      join(tupleDir, 'postcss.config.mjs'),
      `export default {\n  plugins: [['postcss-preset-env', { stage: 3 }], '@tailwindcss/postcss'],\n}\n`,
    )
    try {
      await checkPostcssConfig(tupleDir)
      throw new Error('expected throw')
    } catch (err) {
      const msg = (err as Error).message
      expect(msg).toContain("'postcss-preset-env': {")
      expect(msg).toContain('"stage": 3')
      expect(msg).toContain("'@tailwindcss/postcss': {},")
    }

    // CJS Form A with tuple options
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

    // M1: `.js` file using `module.exports =` + boolean tuple options preserves
    // CJS export syntax and boolean options without silently dropping entries
    const cjsJsDir = makeDir()
    writeFileSync(
      join(cjsJsDir, 'postcss.config.js'),
      `module.exports = { plugins: ['tailwindcss', ['autoprefixer', true], ['cssnano', false]] }\n`,
    )
    try {
      await checkPostcssConfig(cjsJsDir)
      throw new Error('expected throw')
    } catch (err) {
      const msg = (err as Error).message
      expect(msg).toContain('module.exports = {')
      expect(msg).not.toContain('export default {')
      expect(msg).toContain("'tailwindcss': {},")
      expect(msg).toContain("'autoprefixer': true,")
      expect(msg).toContain("'cssnano': false,")
    }

    // M1: when any plugin entry cannot be losslessly represented statically,
    // fail fast naming the string plugins but omit the auto-rewritten snippet
    const lossyDir = makeDir()
    writeFileSync(
      join(lossyDir, 'postcss.config.js'),
      `module.exports = { plugins: ['tailwindcss', ['autoprefixer', dynamicOpts]] }\n`,
    )
    try {
      await checkPostcssConfig(lossyDir)
      throw new Error('expected throw')
    } catch (err) {
      const msg = (err as Error).message
      expect(msg).toContain("'tailwindcss', 'autoprefixer'")
      expect(msg).toContain('Convert `plugins` from an array to object syntax')
      expect(msg).not.toContain('module.exports = {')
      expect(msg).not.toContain('export default {')
    }

    // Unconditional string plugin alongside conditional array spread (`usaco-guide` pattern)
    // must fail fast without emitting a lossy auto-rewritten snippet
    const arraySpreadDir = makeDir()
    writeFileSync(
      join(arraySpreadDir, 'postcss.config.mjs'),
      `const config = {
  plugins: [
    '@tailwindcss/postcss',
    ...(process.env.NODE_ENV === 'production' ? ['cssnano'] : []),
  ],
}
export default config
`,
    )
    try {
      await checkPostcssConfig(arraySpreadDir)
      throw new Error('expected throw')
    } catch (err) {
      const msg = (err as Error).message
      expect(msg).toContain("'@tailwindcss/postcss'")
      expect(msg).toContain('Convert `plugins` from an array to object syntax')
      expect(msg).not.toContain('export default {')
      expect(msg).not.toContain('module.exports = {')
    }

    // TypeScript Form B with import type + type annotation + satisfies
    const tsDir = makeDir()
    writeFileSync(
      join(tsDir, 'postcss.config.ts'),
      `import type { Config } from 'postcss-load-config'
type LocalConfig = Config
const config: LocalConfig = {
  plugins: [['postcss-preset-env', { stage: 3 }]],
} satisfies LocalConfig
export default config
`,
    )
    await expect(checkPostcssConfig(tsDir)).rejects.toThrow(/"stage": 3/)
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

  it('never executes user JS/TS configs and bails out cleanly with ZERO false positives on all non-canonical or dynamic shapes', async () => {
    // Valid object config with comment + side-effect guard MUST NOT execute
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

    // All Codex non-rejection soundness repros (must bail out and never false-reject)
    const bailoutCases: Array<{ file: string; source: string }> = [
      {
        file: 'postcss.config.cjs',
        source: `module.exports = { plugins: {} }\nexports.plugins = ['tailwindcss']\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `const c = { plugins: ['tailwindcss'] }\nconst a = c\na.plugins = {}\nexport default c\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `export default (ctx) => ({ plugins: ['tailwindcss'].filter(() => Boolean(ctx.file)) })\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `export default (ctx) => ({ plugins: ctx.file ? ['tailwindcss'] : {} })\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `let plugins = ['tailwindcss']\nplugins = {}\nexport default { plugins }\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `export default { plugins: ['tailwindcss'], ...{ plugins: {} } }\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `export default { plugins: [...dynamicPlugins] }\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `export default { get ['plugins']() { return {} } }\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `export default { plugins: 'a,b'.split(',') }\n`,
      },
      {
        file: 'postcss.config.mjs',
        source: `export default { plugins: ['tailwindcss'], plugins: {} }\n`,
      },
    ]

    for (const { file, source } of bailoutCases) {
      const dir = makeDir()
      writeFileSync(join(dir, file), source)
      await expect(checkPostcssConfig(dir)).resolves.toBeUndefined()
    }
  })

  it('defers YAML configs (.postcssrc.yaml/.yml and YAML .postcssrc) to Rsbuild while preserving precedence shadowing', async () => {
    const yamlCases = [
      `plugins:\n  - # disabled\n`,
      `"plugins": [false]\n`,
      `plugins:\n  - [cssnano, { preset: default }]\n`,
      `plugins: {}\ncustom:\n  plugins: [cssnano]\n`,
      `plugins:\n  '@tailwindcss/postcss': {}\n`,
    ]
    for (const source of yamlCases) {
      const dir = makeDir()
      writeFileSync(join(dir, '.postcssrc.yaml'), source)
      await expect(checkPostcssConfig(dir)).resolves.toBeUndefined()
    }

    // Non-JSON `.postcssrc` (YAML) also cleanly defers to Rsbuild
    const rcDir = makeDir()
    writeFileSync(
      join(rcDir, '.postcssrc'),
      `plugins:\n  - '@tailwindcss/postcss'\n`,
    )
    await expect(checkPostcssConfig(rcDir)).resolves.toBeUndefined()

    // `.postcssrc.yaml` shadows a lower-precedence `postcss.config.mjs`
    const shadowDir = makeDir()
    writeFileSync(join(shadowDir, '.postcssrc.yaml'), 'plugins: {}\n')
    writeFileSync(
      join(shadowDir, 'postcss.config.mjs'),
      `export default { plugins: ['@tailwindcss/postcss'] }\n`,
    )
    expect(findPostcssConfig(shadowDir)).toBe(
      join(shadowDir, '.postcssrc.yaml'),
    )
    await expect(checkPostcssConfig(shadowDir)).resolves.toBeUndefined()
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

  it('B2: gracefully skips JS/TS AST preflight when TypeScript exports a version-only entry (TS 7.x)', async () => {
    const dir = makeDir()
    writeFileSync(
      join(dir, 'postcss.config.mjs'),
      `export default { plugins: { '@tailwindcss/postcss': {} } }\n`,
    )
    const arrayDir = makeDir()
    writeFileSync(
      join(arrayDir, 'postcss.config.mjs'),
      `export default { plugins: ['@tailwindcss/postcss'] }\n`,
    )
    const jsonDir = makeDir()
    writeFileSync(
      join(jsonDir, '.postcssrc.json'),
      JSON.stringify({ plugins: ['@tailwindcss/postcss'] }),
    )

    rs.resetModules()
    rs.doMock('typescript', () => ({
      version: '7.1.2',
      versionMajorMinor: '7.1',
      default: { version: '7.1.2', versionMajorMinor: '7.1' },
    }))
    try {
      const ts7Preflight = await import('../src/utils/postcss-preflight')
      // Valid and array-shorthand JS/TS configs skip AST preflight without crashing
      await expect(
        ts7Preflight.checkPostcssConfig(dir),
      ).resolves.toBeUndefined()
      await expect(
        ts7Preflight.checkPostcssConfig(arrayDir),
      ).resolves.toBeUndefined()
      // JSON preflight still works without TypeScript AST support
      await expect(ts7Preflight.checkPostcssConfig(jsonDir)).rejects.toThrow(
        /Unsupported PostCSS config syntax/,
      )
    } finally {
      rs.doUnmock('typescript')
      rs.resetModules()
    }
  })
})
