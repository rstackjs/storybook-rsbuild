import type { Rspack } from '@rsbuild/core'
import { isAbsolute, join } from 'node:path'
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
