import type { Rspack } from '@rsbuild/core'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'
import { describe, expect, it } from 'rstack/test'
import { resolvePreactAliases } from '../../src/plugins/preact-compat-alias'

const packageDir = join(import.meta.dirname, '..', '..')
const normalize = (value: unknown) => String(value).replaceAll('\\', '/')

describe('resolvePreactAliases', () => {
  it('points bare preact alias targets at the project preact copy', () => {
    const alias: Rspack.ResolveAlias = {
      react: 'preact/compat',
      'react-dom': 'preact/compat',
      'react/jsx-runtime': 'preact/jsx-runtime',
      multi: ['preact/hooks', false],
    }

    resolvePreactAliases(alias, packageDir)

    expect(isAbsolute(alias.react as string)).toBe(true)
    expect(normalize(alias.react)).toMatch(/node_modules\/preact\/compat$/)
    expect(alias['react-dom']).toBe(alias.react)
    expect(normalize(alias['react/jsx-runtime'])).toMatch(
      /node_modules\/preact\/jsx-runtime$/,
    )
    const [hooks, disabled] = alias.multi as [string, false]
    expect(normalize(hooks)).toMatch(/node_modules\/preact\/hooks$/)
    expect(disabled).toBe(false)
  })

  it('falls back to package exports for virtual preact subpaths', () => {
    const alias: Rspack.ResolveAlias = {
      'react/jsx-dev-runtime': 'preact/jsx-dev-runtime',
    }

    resolvePreactAliases(alias, packageDir)

    const resolved = alias['react/jsx-dev-runtime'] as string
    expect(isAbsolute(resolved)).toBe(true)
    expect(existsSync(resolved)).toBe(true)
    expect(normalize(resolved)).toMatch(/node_modules\/preact\/jsx-runtime\//)
  })

  it('resolves bare targets when configDir is a relative path', () => {
    const alias: Rspack.ResolveAlias = {
      react: 'preact/compat',
    }

    resolvePreactAliases(alias, relative(process.cwd(), packageDir))

    expect(isAbsolute(alias.react as string)).toBe(true)
    expect(normalize(alias.react)).toMatch(/node_modules\/preact\/compat$/)
  })

  it('keeps unresolvable preact subpaths untouched without aborting sibling entries', () => {
    const alias: Rspack.ResolveAlias = {
      broken: 'preact/does-not-exist',
      react: 'preact/compat',
    }

    resolvePreactAliases(alias, packageDir)

    expect(alias.broken).toBe('preact/does-not-exist')
    expect(normalize(alias.react)).toMatch(/node_modules\/preact\/compat$/)
  })

  it('leaves aliases untouched when preact cannot be resolved from configDir', () => {
    const emptyDir = mkdtempSync(join(tmpdir(), 'sb-preact-alias-'))
    const alias: Rspack.ResolveAlias = {
      react: 'preact/compat',
    }

    try {
      resolvePreactAliases(alias, emptyDir)
    } finally {
      rmSync(emptyDir, { recursive: true, force: true })
    }

    expect(alias.react).toBe('preact/compat')
  })

  it('leaves other alias targets untouched', () => {
    const alias: Rspack.ResolveAlias = {
      '@storybook/global': '/abs/global',
      'preact-like': 'preactish/lib',
      off: false,
    }

    resolvePreactAliases(alias, packageDir)

    expect(alias).toEqual({
      '@storybook/global': '/abs/global',
      'preact-like': 'preactish/lib',
      off: false,
    })
  })

  it('ignores a missing or disabled alias map', () => {
    expect(() => resolvePreactAliases(undefined, packageDir)).not.toThrow()
    expect(() => resolvePreactAliases(false, packageDir)).not.toThrow()
  })
})
