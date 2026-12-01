import { resolve } from 'node:path'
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

describe('next-image-loader-stub', () => {
  it('exports raw = true', () => {
    expect(stubLoader.raw).toBe(true)
  })

  it('emits image and returns StaticImageData with probed dimensions', () => {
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

    expect(code).toBe(
      `export default ${JSON.stringify({
        src: 'static/media/src/assets/logo.png',
        height: 1,
        width: 1,
        blurDataURL: 'static/media/src/assets/logo.png',
      })};`,
    )
  })

  it('returns a JSON-escaped bare string export when disableStaticImages is true', () => {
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
    expect(code).toBe(
      `const src = ${JSON.stringify("static/media/src/assets/user's-banner.png")}; export default src;`,
    )
  })
})
