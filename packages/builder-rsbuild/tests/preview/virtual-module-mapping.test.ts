import { relative, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'rstack/test'
import type { Options } from 'storybook/internal/types'
import { getVirtualModules } from '../../src/preview/virtual-module-mapping'
import { createTestOptions } from '../fixtures/options'

const fixtureDir = resolve(__dirname, '../fixtures')

// A normal stories glob (no `node_modules` in it) — Storybook core's generated
// `webpackInclude` carries a `(?!.*node_modules)` guard for these.
const storiesConfig = [
  { directory: './stories', files: '*.stories.tsx', titlePrefix: '' },
]

const createOptions = (
  stories: unknown = storiesConfig,
  configType: 'PRODUCTION' | 'DEVELOPMENT' = 'PRODUCTION',
) => {
  const { options } = createTestOptions({
    presetValues: new Map([
      ['core', { builder: { name: 'storybook-builder-rsbuild', options: {} } }],
      ['stories', stories],
      ['previewAnnotations', []],
    ]),
    overrides: { configType, configDir: fixtureDir },
  })

  return options
}

const getStoriesModule = async (options: Options) => {
  const { virtualModules } = await getVirtualModules(options)
  const storiesPath = resolve(process.cwd(), 'storybook-stories.js')
  return virtualModules[storiesPath]
}

// Rspack's context module drops candidates under `node_modules` natively since
// @rspack/core 2.1.0 (web-infra-dev/rspack#14576), matching webpack's
// `RequireContextPlugin`, so the stories virtual module is upstream's
// `toImportFn` output unchanged — no injected `webpackExclude`.
describe('virtual-module-mapping: stories context leaves node_modules to Rspack', () => {
  it('generates the upstream importFn without a webpackExclude', async () => {
    const mod = await getStoriesModule(createOptions())

    expect(mod).toMatch(/webpackInclude:/)
    expect(mod).not.toMatch(/webpackExclude:/)
  })

  it('also leaves the development importFn untouched', async () => {
    const mod = await getStoriesModule(
      createOptions(storiesConfig, 'DEVELOPMENT'),
    )

    expect(mod).toMatch(/webpackInclude:/)
    expect(mod).not.toMatch(/webpackExclude:/)
  })

  // A brace/extglob alternation whose branch is `node_modules` intentionally
  // targets dependency stories; nothing local should rewrite its include.
  it('does not rewrite a glob targeting node_modules as an alternation branch', async () => {
    const mod = await getStoriesModule(
      createOptions([
        { directory: './@(src|node_modules)', files: '**/*.stories.tsx' },
      ]),
    )

    expect(mod).toMatch(/webpackInclude:/)
    expect(mod).not.toMatch(/webpackExclude:/)
  })
})

describe('virtual-module-mapping: direct story imports (#690)', () => {
  it('does not embed importPipeline in development mode', async () => {
    const mod = await getStoriesModule(
      createOptions(storiesConfig, 'DEVELOPMENT'),
    )

    expect(mod).toContain('const pipeline = (x) => x();')
    expect(mod).not.toContain('importPipeline')
  })

  it('does not leak an unhandled rejection or poison later imports when a story import rejects', async () => {
    const mod = await getStoriesModule(
      createOptions(storiesConfig, 'DEVELOPMENT'),
    )
    const storyDir = `./${relative(
      process.cwd(),
      resolve(fixtureDir, 'stories'),
    ).replaceAll('\\', '/')}`
    const missingStory = `${storyDir}/Design.stories.tsx`
    const existingStory = `${storyDir}/Existing.stories.tsx`

    // Evaluate the generated module body with a controllable dynamic import stub
    // so the test exercises the exact `pipeline` / `importFn` emitted for dev.
    const executable = mod
      .replace(/import\(/g, '__dynamicImport(')
      .replace(/export async function importFn/, 'async function importFn')
    const modules = new Map<string, () => Promise<Record<string, unknown>>>([
      [
        missingStory,
        () =>
          Promise.reject(
            new Error("Cannot find module './Design.stories.tsx'"),
          ),
      ],
      [
        existingStory,
        () => Promise.resolve({ default: { title: 'Existing' } }),
      ],
    ])
    const importFn = runInNewContext(`${executable}\nimportFn;`, {
      __dynamicImport: (specifier: string) => {
        const loader = modules.get(specifier)
        return loader
          ? loader()
          : Promise.reject(new Error(`Unexpected import: ${specifier}`))
      },
    }) as (path: string) => Promise<Record<string, unknown> | undefined>

    const unhandled: unknown[] = []
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason)
    }
    process.on('unhandledRejection', onUnhandled)

    try {
      await expect(importFn(missingStory)).rejects.toThrow(
        "Cannot find module './Design.stories.tsx'",
      )

      // Flush macrotask/microtask turns so any detached rejection fires before checking.
      await new Promise((resolve) => setTimeout(resolve, 0))
      expect(unhandled).toEqual([])

      await expect(importFn(existingStory)).resolves.toEqual({
        default: { title: 'Existing' },
      })
    } finally {
      process.off('unhandledRejection', onUnhandled)
    }
  })
})

describe('virtual-module-mapping: config entry imports', () => {
  it('substitutes the csf import with the builder-context path and keeps externalized imports bare', async () => {
    const options = createOptions()
    const { virtualModules, entries } = await getVirtualModules(options)
    const entry = virtualModules[entries[0]]

    expect(entry).toBeDefined()
    expect(entry).not.toContain('storybook/internal/csf')
    expect(entry).not.toContain('{{csfImportPath}}')

    const csfImport = entry.match(/^import \{ isPreview \} from '(.+)';?$/m)
    // The template double-escapes `\`; undo it to assert on the evaluated Windows path.
    const csfImportPath = csfImport?.[1].replaceAll('\\\\', '\\')
    expect(csfImportPath).toMatch(/^(?:[A-Za-z]:)?[/\\]/)
    expect(csfImportPath).toMatch(/[/\\]dist[/\\]csf[/\\]index\.js$/)

    expect(entry).toContain("from 'storybook/internal/channels'")
    expect(entry).toContain("from 'storybook/internal/core-events'")
    expect(entry).toContain("from 'storybook/preview-api'")
    expect(entry).not.toContain('@storybook/global')
  })
})
