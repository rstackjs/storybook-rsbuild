import type { Rspack } from '@rsbuild/core'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'
import { describe, expect, it } from 'rstack/test'
import { resolvePreactAliases } from '../../src/plugins/preact-compat-alias'

const packageDir = join(import.meta.dirname, '..', '..')
const normalize = (value: unknown) => String(value).replaceAll('\\', '/')

describe('resolvePreactAliases', () => {
  it('resolves the known React-compat aliases to the project preact directories', () => {
    const alias: Rspack.ResolveAlias = {
      react: 'preact/compat',
      'react-dom': 'preact/compat',
      'react-dom/test-utils': ['preact/test-utils', false],
      'react/jsx-runtime': 'preact/jsx-runtime',
    }

    resolvePreactAliases(alias, packageDir)

    const compatDir = alias.react as string
    expect(isAbsolute(compatDir)).toBe(true)
    expect(normalize(compatDir)).toMatch(/node_modules\/preact\/compat$/)
    expect(alias['react-dom']).toBe(compatDir)
    // Directory prefix resolution keeps modern subpaths working under Rspack.
    expect(existsSync(join(compatDir, 'client.mjs'))).toBe(true)
    expect(existsSync(join(compatDir, 'jsx-dev-runtime.mjs'))).toBe(true)
    expect(normalize(alias['react/jsx-runtime'])).toMatch(
      /node_modules\/preact\/jsx-runtime$/,
    )
    const [testUtils, disabled] = alias['react-dom/test-utils'] as [
      string,
      false,
    ]
    expect(normalize(testUtils)).toMatch(/node_modules\/preact\/test-utils$/)
    expect(disabled).toBe(false)
  })

  it('resolves compat aliases when configDir is a relative path', () => {
    const alias: Rspack.ResolveAlias = {
      react: 'preact/compat',
    }

    resolvePreactAliases(alias, relative(process.cwd(), packageDir))

    expect(isAbsolute(alias.react as string)).toBe(true)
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

  it('leaves custom aliases and unrelated entries untouched', () => {
    const alias: Rspack.ResolveAlias = {
      react: '/custom/react',
      custom: 'preact/compat',
      '@storybook/global': '/abs/global',
      off: false,
    }

    resolvePreactAliases(alias, packageDir)

    expect(alias).toEqual({
      react: '/custom/react',
      custom: 'preact/compat',
      '@storybook/global': '/abs/global',
      off: false,
    })
  })

  it('ignores a missing or disabled alias map', () => {
    expect(() => resolvePreactAliases(undefined, packageDir)).not.toThrow()
    expect(() => resolvePreactAliases(false, packageDir)).not.toThrow()
  })
})
