import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'rstack/test'

const PACKAGE_DIR = resolve(__dirname, '..')

const stubLoader: {
  (this: any, content: Buffer): string
  raw?: boolean
} = require('../loaders/next-image-loader-stub.cjs')

// Minimal valid 1x1 PNG (width=1, height=1)
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function evalDefaultExport(
  esmCode: string,
  publicPath?: string,
): Record<string, unknown> | string {
  const cjsCode = esmCode.replace('export default ', 'module.exports = ')
  const mod = { exports: undefined as any }
  const sandbox: Record<string, unknown> = { module: mod, exports: {} }
  if (publicPath !== undefined) {
    sandbox.__webpack_public_path__ = publicPath
  }
  runInNewContext(cjsCode, sandbox)
  return mod.exports
}

describe('next-image-loader-stub', () => {
  it('exports raw = true', () => {
    expect(stubLoader.raw).toBe(true)
  })

  it('emits image and returns StaticImageData with probed dimensions and public path support', () => {
    const emitted: Array<{ filename: string; content: Buffer }> = []
    const ctx = {
      rootContext: PACKAGE_DIR,
      resourcePath: resolve(PACKAGE_DIR, 'src/assets/logo.png'),
      getOptions: () => ({
        filename: 'static/media/[path][name][ext]',
        disableStaticImages: false,
        projectDir: PACKAGE_DIR,
      }),
      emitFile(filename: string, content: Buffer) {
        emitted.push({ filename, content })
      },
    }

    const code = stubLoader.call(ctx, TINY_PNG)
    expect(emitted).toHaveLength(1)
    expect(emitted[0].filename).toBe('static/media/src/assets/logo.png')
    expect(emitted[0].content).toBe(TINY_PNG)

    expect(evalDefaultExport(code)).toEqual({
      src: 'static/media/src/assets/logo.png',
      height: 1,
      width: 1,
      blurDataURL: 'static/media/src/assets/logo.png',
    })
    expect(evalDefaultExport(code, '')).toEqual({
      src: 'static/media/src/assets/logo.png',
      height: 1,
      width: 1,
      blurDataURL: 'static/media/src/assets/logo.png',
    })
    expect(evalDefaultExport(code, 'https://cdn.example.com/sb/')).toEqual({
      src: 'https://cdn.example.com/sb/static/media/src/assets/logo.png',
      height: 1,
      width: 1,
      blurDataURL:
        'https://cdn.example.com/sb/static/media/src/assets/logo.png',
    })
  })

  it('returns a JSON-escaped bare string export prefixed with public path when disableStaticImages is true', () => {
    const emitted: Array<{ filename: string; content: Buffer }> = []
    const ctx = {
      rootContext: PACKAGE_DIR,
      resourcePath: resolve(PACKAGE_DIR, "src/assets/user's-banner.png"),
      getOptions: () => ({
        filename: 'static/media/[path][name][ext]',
        disableStaticImages: true,
        projectDir: PACKAGE_DIR,
      }),
      emitFile(filename: string, content: Buffer) {
        emitted.push({ filename, content })
      },
    }

    const code = stubLoader.call(ctx, TINY_PNG)
    expect(emitted).toHaveLength(1)
    expect(emitted[0].filename).toBe(
      "static/media/src/assets/user's-banner.png",
    )
    // Must be JSON.stringify'd so single quotes in filenames never break JS syntax
    expect(evalDefaultExport(code)).toBe(
      "static/media/src/assets/user's-banner.png",
    )
    expect(evalDefaultExport(code, 'https://cdn.example.com/sb/')).toBe(
      "https://cdn.example.com/sb/static/media/src/assets/user's-banner.png",
    )
  })

  it('sanitizes parent-directory traversal and supports root-level files and hash placeholders without loader-utils3', () => {
    const emitted: Array<{ filename: string; content: Buffer }> = []

    // File directly in rootContext
    stubLoader.call(
      {
        rootContext: PACKAGE_DIR,
        resourcePath: resolve(PACKAGE_DIR, 'hero.png'),
        getOptions: () => ({
          filename: 'static/media/[path][name][ext]',
          disableStaticImages: true,
          projectDir: PACKAGE_DIR,
        }),
        emitFile(filename: string, content: Buffer) {
          emitted.push({ filename, content })
        },
      },
      TINY_PNG,
    )
    expect(emitted[0].filename).toBe('static/media/hero.png')

    // File outside rootContext (`..` sanitized to `_`)
    stubLoader.call(
      {
        rootContext: resolve(PACKAGE_DIR, 'src'),
        resourcePath: resolve(PACKAGE_DIR, 'shared/icon.png'),
        getOptions: () => ({
          filename: 'static/media/[path][name].[hash:8].[ext]',
          disableStaticImages: true,
          projectDir: PACKAGE_DIR,
        }),
        emitFile(filename: string, content: Buffer) {
          emitted.push({ filename, content })
        },
      },
      TINY_PNG,
    )
    expect(emitted[1].filename).toMatch(
      /^static\/media\/_\/shared\/icon\.[a-f0-9]{8}\.png$/,
    )
  })
})
