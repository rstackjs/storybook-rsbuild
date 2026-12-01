import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, rs } from 'rstack/test'

const { impl } = rs.hoisted(() => ({
  impl: rs.fn(function (this: any, _source: unknown) {
    return {
      options: typeof this.getOptions === 'function' ? this.getOptions() : null,
      resourcePath: this.resourcePath,
    }
  }),
}))

rs.mockRequire('next/dist/build/webpack/loaders/next-swc-loader', () => ({
  default: impl,
  raw: true,
  pitch: () => 'should-not-be-forwarded',
}))

const shim: {
  (this: any, ...args: unknown[]): any
  raw?: unknown
  pitch?: unknown
} = require('../loaders/swc-loader-shim.cjs')

describe('swc-loader-shim', () => {
  const tempDirs: string[] = []

  const makeProjectWithSwcLoader = (tag: string) => {
    const dir = mkdtempSync(join(tmpdir(), `sb-swc-shim-${tag}-`))
    tempDirs.push(dir)
    writeFileSync(join(dir, 'package.json'), `{"name":"proj-${tag}"}\n`)
    const loaderDir = join(dir, 'node_modules/next/dist/build/webpack/loaders')
    mkdirSync(loaderDir, { recursive: true })
    writeFileSync(
      join(loaderDir, 'next-swc-loader.js'),
      `module.exports = async function projectSwcLoader(source) {
        await Promise.resolve()
        return {
          tag: ${JSON.stringify(tag)},
          options: this.getOptions(),
          calledOnSameContext: this.checkContext(),
          source: String(source),
        }
      }
      module.exports.raw = true\n`,
    )
    return dir
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      rmSync(tempDirs.pop()!, { recursive: true, force: true })
    }
  })

  it('exports raw = true and leaves pitch undefined', () => {
    expect(shim.raw).toBe(true)
    expect(shim.pitch).toBeUndefined()
  })

  it('delegates directly to next-swc-loader forwarding this and args', () => {
    const fakeThis = {
      resourcePath: '/virtual/entry.js',
      getOptions: () => ({ isServer: false }),
    }
    const result = shim.call(fakeThis, Buffer.from('code'), { version: 3 })

    expect(impl).toHaveBeenCalledTimes(1)
    expect(impl).toHaveBeenCalledWith(Buffer.from('code'), { version: 3 })
    expect(result).toEqual({
      options: { isServer: false },
      resourcePath: '/virtual/entry.js',
    })
  })

  it('resolves next-swc-loader from options.rootDir without wrapping loader context', async () => {
    const dir = makeProjectWithSwcLoader('rootDir')
    const fakeThis = {
      resourcePath: '/virtual/entry.tsx',
      getOptions: () => ({
        isServer: false,
        compilerType: 'client',
        rootDir: dir,
      }),
      checkContext() {
        return Object.is(this, fakeThis)
      },
    }

    const result = await shim.call(fakeThis, Buffer.from('export const x = 1'))
    expect(result).toEqual({
      tag: 'rootDir',
      options: {
        isServer: false,
        compilerType: 'client',
        rootDir: dir,
      },
      calledOnSameContext: true,
      source: 'export const x = 1',
    })
  })

  it('falls back to this.rootContext when options.rootDir is absent', async () => {
    const dir = makeProjectWithSwcLoader('rootContext')
    const fakeThis = {
      rootContext: dir,
      resourcePath: '/virtual/entry.tsx',
      getOptions: () => ({ isServer: false }),
      checkContext() {
        return Object.is(this, fakeThis)
      },
    }

    const result = await shim.call(fakeThis, Buffer.from('export const y = 2'))
    expect(result).toEqual({
      tag: 'rootContext',
      options: { isServer: false },
      calledOnSameContext: true,
      source: 'export const y = 2',
    })
  })
})
