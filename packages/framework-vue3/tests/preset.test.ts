import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { join } from 'pathe'
import { afterEach, beforeEach, describe, expect, it, rs } from 'rstack/test'
import * as commonActual from 'storybook/internal/common' with {
  rstest: 'importActual',
}
import {
  getProjectRoot,
  loadAllPresets,
  resolveAddonName,
} from 'storybook/internal/common'
import { once } from 'storybook/internal/node-logger'
import type { Options, TypescriptOptions } from 'storybook/internal/types'
import { typescript as typescriptPreset } from '../src/preset'
import type { FrameworkOptions } from '../src/types'

rs.mock('storybook/internal/common', () => ({
  ...commonActual,
  getProjectRoot: rs.fn(() => commonActual.getProjectRoot()),
}))

const fixtureDir = resolve(__dirname, 'fixtures/vue3-preset-chain')
const configDir = resolve(fixtureDir, '.storybook')
const outputDir = resolve(fixtureDir, 'storybook-static')
const frameworkPreset = resolve(__dirname, '../preset.js')

type LoadOptions = Parameters<typeof loadAllPresets>[0]

const baseOptions = {
  configDir,
  outputDir,
  corePresets: [],
  overridePresets: [],
  packageJson: {},
} as unknown as LoadOptions

describe('Vue 3 preset chain', () => {
  it('composes the docgen provider once', async () => {
    const frameworkPresets = await loadAllPresets({
      ...baseOptions,
      corePresets: [frameworkPreset],
    })
    const { renderer } = (await frameworkPresets.apply('core', {})) as {
      renderer?: string
    }

    expect(renderer).toBeTruthy()

    const rendererPreset = resolveAddonName(configDir, renderer!, baseOptions)
    expect(rendererPreset).toBeTruthy()

    const presets = await loadAllPresets({
      ...baseOptions,
      corePresets: [rendererPreset!, frameworkPreset],
    })
    const providers = await presets.apply<Array<{ moduleSpecifier: string }>>(
      'experimental_docgenProvider',
      [],
    )

    expect(providers).toHaveLength(1)
  })
})

describe('typescript', () => {
  let projectDir: string

  const optionsWith = (
    docgen: FrameworkOptions['docgen'],
    features: Record<string, boolean> = {},
  ) =>
    ({
      presets: {
        apply: async (key: string) => {
          if (key === 'frameworkOptions') {
            return { docgen }
          }
          return key === 'features' ? features : {}
        },
      },
    }) as unknown as Options

  const runTypescriptPreset = async (
    docgen: FrameworkOptions['docgen'],
    typescript: Partial<TypescriptOptions> = {},
    features: Record<string, boolean> = { docgenServer: true },
  ) => {
    if (typeof typescriptPreset !== 'function') {
      throw new Error('Expected typescript preset to be a function')
    }
    return typescriptPreset(typescript, optionsWith(docgen, features))
  }

  beforeEach(() => {
    projectDir = mkdtempSync(join(tmpdir(), 'sb-rsbuild-vue3-preset-'))
    writeFileSync(join(projectDir, 'tsconfig.docgen.json'), '{}')
    rs.mocked(getProjectRoot).mockReturnValue(projectDir)
  })

  afterEach(() => {
    rmSync(projectDir, { recursive: true, force: true })
    rs.restoreAllMocks()
    once.clear()
    rs.mocked(getProjectRoot).mockImplementation(() =>
      commonActual.getProjectRoot(),
    )
  })

  it('sets typescript.docgenTsconfig from docgen.tsconfig, from the project root', async () => {
    const result = await runTypescriptPreset({
      plugin: 'vue-component-meta',
      tsconfig: 'tsconfig.docgen.json',
    })

    expect(result?.docgenTsconfig).toBe(
      join(projectDir, 'tsconfig.docgen.json'),
    )
    expect(result?.skipCompiler).toBe(true)
  })

  it('keeps a typescript.docgenTsconfig the main config sets', async () => {
    const result = await runTypescriptPreset(
      { plugin: 'vue-component-meta', tsconfig: 'tsconfig.docgen.json' },
      { docgenTsconfig: '../tsconfig.other.json' },
    )

    expect(result?.docgenTsconfig).toBe('../tsconfig.other.json')
    expect(result?.skipCompiler).toBe(true)
  })

  it('warns and leaves it unset when docgen.tsconfig does not exist', async () => {
    const warn = rs.spyOn(once, 'warn').mockImplementation(() => {})

    const result = await runTypescriptPreset({
      plugin: 'vue-component-meta',
      tsconfig: 'tsconfig.missing.json',
    })

    expect(result?.docgenTsconfig).toBeUndefined()
    expect(result?.skipCompiler).toBe(true)
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(join(projectDir, 'tsconfig.missing.json')),
    )
  })

  it('leaves it unset and stays quiet when builder docgen reads docgen.tsconfig', async () => {
    const warn = rs.spyOn(once, 'warn').mockImplementation(() => {})

    const result = await runTypescriptPreset(
      { plugin: 'vue-component-meta', tsconfig: 'tsconfig.missing.json' },
      {},
      { docgenServer: false },
    )

    expect(result?.docgenTsconfig).toBeUndefined()
    expect(result?.skipCompiler).toBe(true)
    expect(warn).not.toHaveBeenCalled()
  })

  it.each([undefined, false as const, 'vue-component-meta' as const])(
    'leaves it unset for docgen: %s',
    async (docgen) => {
      const result = await runTypescriptPreset(docgen)

      expect(result?.docgenTsconfig).toBeUndefined()
      expect(result?.skipCompiler).toBe(true)
    },
  )
})
