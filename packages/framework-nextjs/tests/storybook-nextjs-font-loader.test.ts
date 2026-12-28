import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { afterEach, describe, expect, it, rs } from 'rstack/test'

const PACKAGE_DIR = resolve(__dirname, '..')

const loader: (
  this: any,
) => Promise<string> = require('../loaders/storybook-nextjs-font-loader.cjs')

function makeLoaderContext({
  query,
  context,
  mode,
  rootContext = PACKAGE_DIR,
  projectDir = PACKAGE_DIR,
  emitted = [] as Array<{ filename: string; content: Buffer }>,
  dependencies = [] as string[],
}: {
  query: object
  context: string
  mode?: string
  rootContext?: string
  projectDir?: string
  emitted?: Array<{ filename: string; content: Buffer }>
  dependencies?: string[]
}) {
  return {
    resourceQuery: `?${JSON.stringify(query)}`,
    context,
    mode,
    rootContext,
    getOptions: () => ({ projectDir }),
    addDependency(file: string) {
      dependencies.push(file)
    },
    emitFile(filename: string, content: Buffer) {
      emitted.push({ filename, content })
    },
  }
}

describe('storybook-nextjs-font-loader', () => {
  const tempDirs: string[] = []
  const makeTempDir = () => {
    const dir = mkdtempSync(join(tmpdir(), 'sb-font-loader-'))
    tempDirs.push(dir)
    return dir
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  it('returns an empty module for a non-next/font source', async () => {
    const ctx = makeLoaderContext({
      query: { path: 'app/page.tsx', import: 'Inter', arguments: [{}] },
      context: '/project/node_modules/some-pkg',
    })
    await expect(loader.call(ctx)).resolves.toBe('module.exports = {}')
  })

  it('emits local font assets via this.emitFile with runtime __webpack_public_path__ and font-face dedup guard', async () => {
    const projectDir = makeTempDir()
    const assetsDir = join(projectDir, 'src/stories/assets')
    mkdirSync(assetsDir, { recursive: true })
    const fontBytes = Buffer.from('wOF2-fake-local-font-bytes')
    const fontPath = join(assetsDir, 'custom.woff2')
    writeFileSync(fontPath, fontBytes)

    const emitted: Array<{ filename: string; content: Buffer }> = []
    const dependencies: string[] = []
    const ctx = makeLoaderContext({
      query: {
        path: 'src/stories/LocalFont.stories.tsx',
        import: '',
        arguments: [
          {
            src: './assets/custom.woff2',
            display: 'optional',
            weight: '500',
            variable: '--font-custom',
          },
        ],
      },
      context: '/project/node_modules/next/font/local',
      rootContext: projectDir,
      projectDir,
      emitted,
      dependencies,
    })

    const output = await loader.call(ctx)

    // Dependency tracked and asset emitted under static/media/<name>.<hash>.woff2
    expect(dependencies).toEqual([fontPath])
    expect(emitted).toHaveLength(1)
    expect(emitted[0].filename).toMatch(
      /^static\/media\/custom\.[a-f0-9]{8}\.woff2$/,
    )
    expect(emitted[0].content).toEqual(fontBytes)

    // Runtime public path resolution & JSON-safe strings
    expect(output).toContain('__webpack_public_path__')
    expect(output).toContain("|| './'")
    expect(output).toContain(emitted[0].filename)
    expect(output).toContain("format('woff2')")

    // font-display restored (optional → block for Storybook visibility)
    expect(output).toContain('font-display: block;')
    expect(output).not.toContain('font-display: optional;')

    // Dedup guard matches the style element id (`font-face-<id>`)
    const idMatch = output.match(
      /style\.setAttribute\('id',\s*("font-face-[^"]+")\)/,
    )
    expect(idMatch).not.toBeNull()
    expect(output).toContain(`document.getElementById(${idMatch![1]})`)
    expect(output).not.toContain('id-font-')

    // Evaluates cleanly as CommonJS module and exports className, style, variable
    const mod = { exports: {} as any }
    runInNewContext(output, {
      module: mod,
      exports: mod.exports,
      document: undefined,
    })
    expect(mod.exports.className).toMatch(/^font-[a-f0-9]{6}-500$/)
    expect(mod.exports.style).toEqual({
      fontFamily: expect.stringMatching(/^font-[a-f0-9]{6}$/),
      fontWeight: '500',
    })
    expect(mod.exports.variable).toMatch(/^__variable_font-[a-f0-9]{6}-500$/)
  })

  it('handles array src for local fonts (multiple weights/styles)', async () => {
    const projectDir = makeTempDir()
    const assetsDir = join(projectDir, 'fonts')
    mkdirSync(assetsDir, { recursive: true })
    writeFileSync(join(assetsDir, 'reg.woff2'), Buffer.from('regular-bytes'))
    writeFileSync(join(assetsDir, 'bold.woff2'), Buffer.from('bold-bytes'))

    const emitted: Array<{ filename: string; content: Buffer }> = []
    const ctx = makeLoaderContext({
      query: {
        path: 'src/app.tsx',
        import: '',
        arguments: [
          {
            src: [
              { path: '../fonts/reg.woff2', weight: '400', style: 'normal' },
              { path: '../fonts/bold.woff2', weight: '700', style: 'italic' },
            ],
            display: 'swap',
          },
        ],
      },
      context: 'C:\\proj\\node_modules\\next\\font\\local',
      rootContext: projectDir,
      projectDir,
      emitted,
    })

    const output = await loader.call(ctx)
    expect(emitted).toHaveLength(2)
    expect(emitted.map((e) => e.filename).sort()).toEqual([
      expect.stringMatching(/^static\/media\/bold\.[a-f0-9]{8}\.woff2$/),
      expect.stringMatching(/^static\/media\/reg\.[a-f0-9]{8}\.woff2$/),
    ])
    expect(output).toContain('font-weight: 400;')
    expect(output).toContain('font-weight: 700;')
    expect(output).toContain('font-style: italic;')
    expect(output).toContain('font-display: swap;')
  })

  it('produces distinct font IDs when the same src is reused with different options', async () => {
    const projectDir = makeTempDir()
    const assetsDir = join(projectDir, 'fonts')
    mkdirSync(assetsDir, { recursive: true })
    writeFileSync(join(assetsDir, 'shared.woff2'), Buffer.from('shared-bytes'))

    const makeCall = (args: Record<string, unknown>) =>
      loader.call(
        makeLoaderContext({
          query: {
            path: 'src/fonts.ts',
            import: '',
            arguments: [{ src: '../fonts/shared.woff2', ...args }],
          },
          context: '/proj/node_modules/next/font/local',
          rootContext: projectDir,
          projectDir,
        }),
      )

    const outFirst = await makeCall({ variable: '--font-first', weight: '400' })
    const outSecond = await makeCall({
      variable: '--font-second',
      weight: '700',
    })

    const id1 = /style\.setAttribute\('id',\s*"(font-face-[^"]+)"\)/.exec(
      outFirst,
    )?.[1]
    const id2 = /style\.setAttribute\('id',\s*"(font-face-[^"]+)"\)/.exec(
      outSecond,
    )?.[1]
    expect(id1).toBeDefined()
    expect(id2).toBeDefined()
    expect(id1).not.toBe(id2)
    expect(outFirst).toContain('--font-first')
    expect(outSecond).toContain('--font-second')
  })

  it('updates existing font-face style in place when a local font file changes during HMR', async () => {
    const projectDir = makeTempDir()
    const assetsDir = join(projectDir, 'fonts')
    mkdirSync(assetsDir, { recursive: true })
    const fontFile = join(assetsDir, 'editable.woff2')

    const loadOnce = (bytes: Buffer) => {
      writeFileSync(fontFile, bytes)
      const emitted: Array<{ filename: string; content: Buffer }> = []
      return loader
        .call(
          makeLoaderContext({
            query: {
              path: 'src/fonts.ts',
              import: '',
              arguments: [{ src: '../fonts/editable.woff2', weight: '400' }],
            },
            context: '/proj/node_modules/next/font/local',
            rootContext: projectDir,
            projectDir,
            emitted,
          }),
        )
        .then((output) => ({ output, emitted }))
    }

    const first = await loadOnce(Buffer.from('font-bytes-v1'))
    const second = await loadOnce(Buffer.from('font-bytes-v2'))
    expect(first.emitted[0].filename).not.toBe(second.emitted[0].filename)

    const styles = new Map<string, { id: string; innerHTML: string }>()
    let appendCount = 0
    const fakeDocument = {
      getElementById: (id: string) => styles.get(id) ?? null,
      createElement: () => {
        const el = {
          id: '',
          innerHTML: '',
          setAttribute(name: string, value: string) {
            if (name === 'id') el.id = value
          },
        }
        return el
      },
      head: {
        appendChild(el: { id: string; innerHTML: string }) {
          appendCount += 1
          styles.set(el.id, el)
        },
      },
    }

    runInNewContext(first.output, {
      module: { exports: {} },
      exports: {},
      document: fakeDocument,
    })
    expect(appendCount).toBe(2)

    const fontStyleId = [...styles.keys()].find((k) =>
      k.startsWith('font-face-'),
    )!
    expect(styles.get(fontStyleId)!.innerHTML).toContain(
      first.emitted[0].filename,
    )

    // Re-evaluating with updated font bytes updates the existing <style> in place
    runInNewContext(second.output, {
      module: { exports: {} },
      exports: {},
      document: fakeDocument,
    })
    expect(appendCount).toBe(2)
    expect(styles.get(fontStyleId)!.innerHTML).toContain(
      second.emitted[0].filename,
    )
    expect(styles.get(fontStyleId)!.innerHTML).not.toContain(
      first.emitted[0].filename,
    )
  })

  it('caches Google font CSS across repeated loads without evicting on the second hit', async () => {
    const projectDir = makeTempDir()
    const fetchSpy = rs.fn(
      async () =>
        `@font-face { font-family: 'Inter'; font-display: swap; src: url(https://fonts.gstatic.com/inter.woff2); }`,
    )
    const googleDir = join(
      projectDir,
      'node_modules/next/dist/compiled/@next/font/dist/google',
    )
    mkdirSync(googleDir, { recursive: true })
    writeFileSync(join(projectDir, 'package.json'), '{"name":"gfont-proj"}\n')
    writeFileSync(
      join(googleDir, 'validate-google-font-function-call.js'),
      `exports.validateGoogleFontFunctionCall = () => ({
        fontFamily: 'Inter',
        weights: ['400'],
        styles: ['normal'],
        selectedVariableAxes: undefined,
        display: 'swap',
        variable: '--font-inter',
      })\n`,
    )
    writeFileSync(
      join(googleDir, 'get-font-axes.js'),
      `exports.getFontAxes = () => ({ wght: ['400'], ital: ['0'] })\n`,
    )
    writeFileSync(
      join(googleDir, 'get-google-fonts-url.js'),
      `exports.getGoogleFontsUrl = () => 'https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap'\n`,
    )
    ;(globalThis as any).__SB_TEST_FETCH_GFONT = fetchSpy
    writeFileSync(
      join(googleDir, 'fetch-css-from-google-fonts.js'),
      `exports.fetchCSSFromGoogleFonts = (...args) => globalThis.__SB_TEST_FETCH_GFONT(...args)\n`,
    )

    try {
      const makeCtx = () =>
        makeLoaderContext({
          query: {
            path: 'app/layout.tsx',
            import: 'Inter',
            arguments: [{ subsets: ['latin'] }],
          },
          context: '/project/node_modules/next/font/google',
          rootContext: projectDir,
          projectDir,
        })

      const out1 = await loader.call(makeCtx())
      const out2 = await loader.call(makeCtx())
      const out3 = await loader.call(makeCtx())

      // Cache stays warm across all 3 hits (no 2nd-hit eviction)
      expect(fetchSpy).toHaveBeenCalledTimes(1)
      expect(out1).toBe(out2)
      expect(out2).toBe(out3)
      expect(out1).toMatch(
        /document\.getElementById\("font-face-[a-f0-9]{6}"\)/,
      )
      expect(out1).not.toContain('__webpack_public_path__')
    } finally {
      delete (globalThis as any).__SB_TEST_FETCH_GFONT
    }
  })

  it('deduplicates Google font-face CSS while injecting distinct variable declarations', async () => {
    const projectDir = makeTempDir()
    const fetchSpy = rs.fn(
      async () =>
        `@font-face { font-family: 'Inter'; font-display: swap; src: url(https://fonts.gstatic.com/inter-vars.woff2); }`,
    )
    const googleDir = join(
      projectDir,
      'node_modules/next/dist/compiled/@next/font/dist/google',
    )
    mkdirSync(googleDir, { recursive: true })
    writeFileSync(join(projectDir, 'package.json'), '{"name":"gfont-vars"}\n')
    writeFileSync(
      join(googleDir, 'validate-google-font-function-call.js'),
      `exports.validateGoogleFontFunctionCall = (_family, props) => ({
        fontFamily: 'Inter',
        weights: ['400'],
        styles: ['normal'],
        selectedVariableAxes: undefined,
        display: 'swap',
        variable: props.variable,
      })\n`,
    )
    writeFileSync(
      join(googleDir, 'get-font-axes.js'),
      `exports.getFontAxes = () => ({ wght: ['400'], ital: ['0'] })\n`,
    )
    writeFileSync(
      join(googleDir, 'get-google-fonts-url.js'),
      `exports.getGoogleFontsUrl = () => 'https://fonts.googleapis.com/css2?family=Inter:wght@400&display=swap&vars=1'\n`,
    )
    ;(globalThis as any).__SB_TEST_FETCH_GFONT_VARS = fetchSpy
    writeFileSync(
      join(googleDir, 'fetch-css-from-google-fonts.js'),
      `exports.fetchCSSFromGoogleFonts = (...args) => globalThis.__SB_TEST_FETCH_GFONT_VARS(...args)\n`,
    )

    try {
      const makeCtx = (variable: string) =>
        makeLoaderContext({
          query: {
            path: 'app/layout.tsx',
            import: 'Inter',
            arguments: [{ subsets: ['latin'], variable }],
          },
          context: '/project/node_modules/next/font/google',
          rootContext: projectDir,
          projectDir,
        })

      const outA = await loader.call(makeCtx('--font-sans'))
      const outB = await loader.call(makeCtx('--font-body'))

      // Simulate loading both modules into the same preview document
      const styles = new Map<string, { id: string; innerHTML: string }>()
      const fakeDocument = {
        getElementById: (id: string) => styles.get(id) ?? null,
        createElement: () => {
          const el = {
            id: '',
            innerHTML: '',
            setAttribute(k: string, v: string) {
              if (k === 'id') el.id = v
            },
          }
          return el
        },
        head: {
          appendChild(el: { id: string; innerHTML: string }) {
            styles.set(el.id, el)
          },
        },
      }

      const modA = { exports: {} as Record<string, any> }
      const modB = { exports: {} as Record<string, any> }
      runInNewContext(outA, {
        module: modA,
        exports: modA.exports,
        document: fakeDocument,
      })
      runInNewContext(outB, {
        module: modB,
        exports: modB.exports,
        document: fakeDocument,
      })

      // M2: distinct Google font `variable` options must export distinct
      // `.variable` class names and emit separate CSS selectors so one element
      // never receives both CSS variables.
      expect(modA.exports.variable).toMatch(
        /^__variable_inter-normal-400_[a-f0-9]{6}$/,
      )
      expect(modB.exports.variable).toMatch(
        /^__variable_inter-normal-400_[a-f0-9]{6}$/,
      )
      expect(modA.exports.variable).not.toBe(modB.exports.variable)

      const allIds = [...styles.keys()]
      expect(allIds.filter((id) => id.startsWith('font-face-'))).toHaveLength(1)
      const classNameStyles = [...styles.values()].filter((s) =>
        s.id.startsWith('classnames-'),
      )
      expect(classNameStyles).toHaveLength(2)

      const sansStyle = classNameStyles.find((s) =>
        s.innerHTML.includes(`.${modA.exports.variable}`),
      )
      const bodyStyle = classNameStyles.find((s) =>
        s.innerHTML.includes(`.${modB.exports.variable}`),
      )
      expect(sansStyle?.innerHTML).toContain(
        `.${modA.exports.variable} { --font-sans: 'Inter'; }`,
      )
      expect(sansStyle?.innerHTML).not.toContain('--font-body')
      expect(bodyStyle?.innerHTML).toContain(
        `.${modB.exports.variable} { --font-body: 'Inter'; }`,
      )
      expect(bodyStyle?.innerHTML).not.toContain('--font-sans')
    } finally {
      delete (globalThis as any).__SB_TEST_FETCH_GFONT_VARS
    }
  })

  it('passes isDev based on bundler mode to fetchCSSFromGoogleFonts', async () => {
    const projectDir = makeTempDir()
    const fetchSpy = rs.fn(
      async (url: string) =>
        `@font-face { font-family: 'Inter'; font-display: swap; src: url(${url}); }`,
    )
    const googleDir = join(
      projectDir,
      'node_modules/next/dist/compiled/@next/font/dist/google',
    )
    mkdirSync(googleDir, { recursive: true })
    writeFileSync(join(projectDir, 'package.json'), '{"name":"gfont-mode"}\n')
    writeFileSync(
      join(googleDir, 'validate-google-font-function-call.js'),
      `exports.validateGoogleFontFunctionCall = (_family, props) => ({
        fontFamily: props.weight === '700' ? 'Lato' : 'Roboto',
        weights: [props.weight],
        styles: ['normal'],
        selectedVariableAxes: undefined,
        display: 'swap',
      })\n`,
    )
    writeFileSync(
      join(googleDir, 'get-font-axes.js'),
      `exports.getFontAxes = (_f, weights) => ({ wght: weights })\n`,
    )
    writeFileSync(
      join(googleDir, 'get-google-fonts-url.js'),
      `exports.getGoogleFontsUrl = (family) => 'https://fonts.googleapis.com/css2?family=' + family + '&mode-test=1'\n`,
    )
    ;(globalThis as any).__SB_TEST_FETCH_GFONT_MODE = fetchSpy
    writeFileSync(
      join(googleDir, 'fetch-css-from-google-fonts.js'),
      `exports.fetchCSSFromGoogleFonts = (...args) => globalThis.__SB_TEST_FETCH_GFONT_MODE(...args)\n`,
    )

    try {
      await loader.call(
        makeLoaderContext({
          query: {
            path: 'app/layout.tsx',
            import: 'Roboto',
            arguments: [{ weight: '400' }],
          },
          context: '/project/node_modules/next/font/google',
          mode: 'production',
          rootContext: projectDir,
          projectDir,
        }),
      )
      await loader.call(
        makeLoaderContext({
          query: {
            path: 'app/layout.tsx',
            import: 'Lato',
            arguments: [{ weight: '700' }],
          },
          context: '/project/node_modules/next/font/google',
          mode: 'development',
          rootContext: projectDir,
          projectDir,
        }),
      )

      expect(fetchSpy).toHaveBeenNthCalledWith(
        1,
        'https://fonts.googleapis.com/css2?family=Roboto&mode-test=1',
        'Roboto',
        false,
      )
      expect(fetchSpy).toHaveBeenNthCalledWith(
        2,
        'https://fonts.googleapis.com/css2?family=Lato&mode-test=1',
        'Lato',
        true,
      )
    } finally {
      delete (globalThis as any).__SB_TEST_FETCH_GFONT_MODE
    }
  })
})
