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

function makeGifBuffer(
  width: number,
  height: number,
  sig: 'GIF87a' | 'GIF89a' = 'GIF89a',
): Buffer {
  const buf = Buffer.alloc(14)
  buf.write(sig, 0, 'ascii')
  buf.writeUInt16LE(width, 6)
  buf.writeUInt16LE(height, 8)
  return buf
}

function makeJpegBuffer(
  width: number,
  height: number,
  sofMarker = 0xc0,
): Buffer {
  // SOI + APP1 (dummy EXIF segment) + SOF + EOI
  const app1 = Buffer.from([0xff, 0xe1, 0x00, 0x06, 0x45, 0x78, 0x69, 0x66])
  const sof = Buffer.alloc(11)
  sof[0] = 0xff
  sof[1] = sofMarker
  sof.writeUInt16BE(9, 2)
  sof[4] = 8
  sof.writeUInt16BE(height, 5)
  sof.writeUInt16BE(width, 7)
  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    app1,
    sof,
    Buffer.from([0xff, 0xd9]),
  ])
}

function makeBmpBuffer(
  width: number,
  height: number,
  coreHeader = false,
): Buffer {
  if (coreHeader) {
    const buf = Buffer.alloc(26)
    buf.write('BM', 0, 'ascii')
    buf.writeUInt32LE(12, 14)
    buf.writeUInt16LE(width, 18)
    buf.writeUInt16LE(height, 20)
    return buf
  }
  const buf = Buffer.alloc(30)
  buf.write('BM', 0, 'ascii')
  buf.writeUInt32LE(40, 14)
  buf.writeInt32LE(width, 18)
  buf.writeInt32LE(height, 22)
  return buf
}

function makeIcoBuffer(entries: Array<[number, number]>): Buffer {
  const buf = Buffer.alloc(6 + entries.length * 16)
  buf.writeUInt16LE(0, 0)
  buf.writeUInt16LE(1, 2)
  buf.writeUInt16LE(entries.length, 4)
  entries.forEach(([w, h], idx) => {
    const off = 6 + idx * 16
    buf[off] = w === 256 ? 0 : w
    buf[off + 1] = h === 256 ? 0 : h
  })
  return buf
}

function makeWebpVp8Buffer(width: number, height: number): Buffer {
  const buf = Buffer.alloc(30)
  buf.write('RIFF', 0, 'ascii')
  buf.write('WEBP', 8, 'ascii')
  buf.write('VP8 ', 12, 'ascii')
  buf[23] = 0x9d
  buf[24] = 0x01
  buf[25] = 0x2a
  buf.writeUInt16LE(width & 0x3fff, 26)
  buf.writeUInt16LE(height & 0x3fff, 28)
  return buf
}

function makeWebpVp8lBuffer(width: number, height: number): Buffer {
  const buf = Buffer.alloc(30)
  buf.write('RIFF', 0, 'ascii')
  buf.write('WEBP', 8, 'ascii')
  buf.write('VP8L', 12, 'ascii')
  buf[20] = 0x2f
  const bits = ((width - 1) & 0x3fff) | (((height - 1) & 0x3fff) << 14)
  buf.writeUInt32LE(bits >>> 0, 21)
  return buf
}

function makeWebpVp8xBuffer(width: number, height: number): Buffer {
  const buf = Buffer.alloc(30)
  buf.write('RIFF', 0, 'ascii')
  buf.write('WEBP', 8, 'ascii')
  buf.write('VP8X', 12, 'ascii')
  const w = width - 1
  const h = height - 1
  buf[24] = w & 0xff
  buf[25] = (w >> 8) & 0xff
  buf[26] = (w >> 16) & 0xff
  buf[27] = h & 0xff
  buf[28] = (h >> 8) & 0xff
  buf[29] = (h >> 16) & 0xff
  return buf
}

function box(type: string, body: Buffer): Buffer {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(8 + body.length, 0)
  header.write(type, 4, 'ascii')
  return Buffer.concat([header, body])
}

function makeAvifBuffer(width: number, height: number, rotation = 0): Buffer {
  const ftyp = box('ftyp', Buffer.from('avif\0\0\0\0mif1avif', 'ascii'))
  const ispeBody = Buffer.alloc(12)
  ispeBody.writeUInt32BE(width, 4)
  ispeBody.writeUInt32BE(height, 8)
  const ipcoChildren = [box('ispe', ispeBody)]
  if (rotation) {
    ipcoChildren.push(box('irot', Buffer.from([rotation])))
  }
  const ipco = box('ipco', Buffer.concat(ipcoChildren))
  const iprp = box('iprp', ipco)
  const meta = box('meta', Buffer.concat([Buffer.alloc(4), iprp]))
  return Buffer.concat([ftyp, meta])
}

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

function runStub(filename: string, content: Buffer) {
  const emitted: Array<{ filename: string; content: Buffer }> = []
  const code = stubLoader.call(
    {
      rootContext: PACKAGE_DIR,
      resourcePath: resolve(PACKAGE_DIR, filename),
      getOptions: () => ({
        filename: 'static/media/[path][name][ext]',
        disableStaticImages: false,
      }),
      emitFile(out: string, buf: Buffer) {
        emitted.push({ filename: out, content: buf })
      },
    },
    content,
  )
  return { emitted, result: evalDefaultExport(code) as Record<string, unknown> }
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

  it('reads dimensions for JPEG, GIF, WebP (VP8/VP8L/VP8X), AVIF, BMP, and ICO without next/dist/compiled/image-size', () => {
    expect(
      runStub('img.jpg', makeJpegBuffer(320, 240, 0xc0)).result,
    ).toMatchObject({ width: 320, height: 240 })
    expect(
      runStub('prog.jpeg', makeJpegBuffer(640, 480, 0xc2)).result,
    ).toMatchObject({ width: 640, height: 480 })
    expect(
      runStub('anim.gif', makeGifBuffer(120, 80, 'GIF89a')).result,
    ).toMatchObject({ width: 120, height: 80 })
    expect(
      runStub('old.gif', makeGifBuffer(48, 32, 'GIF87a')).result,
    ).toMatchObject({ width: 48, height: 32 })
    expect(
      runStub('lossy.webp', makeWebpVp8Buffer(400, 300)).result,
    ).toMatchObject({ width: 400, height: 300 })
    expect(
      runStub('lossless.webp', makeWebpVp8lBuffer(250, 125)).result,
    ).toMatchObject({ width: 250, height: 125 })
    expect(
      runStub('ext.webp', makeWebpVp8xBuffer(1920, 1080)).result,
    ).toMatchObject({ width: 1920, height: 1080 })
    expect(
      runStub('photo.avif', makeAvifBuffer(800, 600)).result,
    ).toMatchObject({ width: 800, height: 600 })
    expect(
      runStub('rotated.avif', makeAvifBuffer(800, 600, 1)).result,
    ).toMatchObject({ width: 600, height: 800 })
    expect(runStub('topdown.bmp', makeBmpBuffer(64, -32)).result).toMatchObject(
      { width: 64, height: 32 },
    )
    expect(
      runStub('core.bmp', makeBmpBuffer(16, 16, true)).result,
    ).toMatchObject({ width: 16, height: 16 })
    expect(
      runStub(
        'favicon.ico',
        makeIcoBuffer([
          [16, 16],
          [256, 256],
          [32, 32],
        ]),
      ).result,
    ).toMatchObject({ width: 256, height: 256 })

    expect(() => runStub('corrupt.png', Buffer.from('not an image'))).toThrow(
      /Unsupported or corrupt image file/,
    )
  })

  it('rejects malformed JPEG SOF segments with length < 7 and caps AVIF box recursion depth', () => {
    // Malformed JPEG with SOF0 length=2 followed by bytes that would decode as 4x3 if unchecked
    const badJpeg = Buffer.from('ffd8ffc000020000030004', 'hex')
    expect(() => runStub('malformed.jpg', badJpeg)).toThrow(
      /Unsupported or corrupt image file/,
    )

    // Deeply nested ISOBMFF `ipco` boxes wrapping a valid `ispe` must bail at max depth without stack overflow
    const ftyp = box('ftyp', Buffer.from('avif\0\0\0\0mif1avif', 'ascii'))
    const ispeBody = Buffer.alloc(12)
    ispeBody.writeUInt32BE(64, 4)
    ispeBody.writeUInt32BE(64, 8)
    let nested = box('ispe', ispeBody)
    for (let i = 0; i < 2000; i++) {
      nested = box('ipco', nested)
    }
    const deeplyNestedAvif = Buffer.concat([ftyp, nested])
    expect(() => runStub('deep.avif', deeplyNestedAvif)).toThrow(
      /Unsupported or corrupt image file/,
    )
  })

  it('returns a JSON-escaped bare string export prefixed with public path when disableStaticImages is true', () => {
    const emitted: Array<{ filename: string; content: Buffer }> = []
    const ctx = {
      rootContext: PACKAGE_DIR,
      resourcePath: resolve(PACKAGE_DIR, "src/assets/user's-banner.png"),
      getOptions: () => ({
        filename: 'static/media/[path][name][ext]',
        disableStaticImages: true,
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
    expect(evalDefaultExport(code)).toBe(
      "static/media/src/assets/user's-banner.png",
    )
    expect(evalDefaultExport(code, 'https://cdn.example.com/sb/')).toBe(
      "https://cdn.example.com/sb/static/media/src/assets/user's-banner.png",
    )
  })

  it('sanitizes parent-directory traversal and supports root-level files and hash placeholders without loader-utils3', () => {
    const emitted: Array<{ filename: string; content: Buffer }> = []

    stubLoader.call(
      {
        rootContext: PACKAGE_DIR,
        resourcePath: resolve(PACKAGE_DIR, 'hero.png'),
        getOptions: () => ({
          filename: 'static/media/[path][name][ext]',
          disableStaticImages: true,
        }),
        emitFile(filename: string, content: Buffer) {
          emitted.push({ filename, content })
        },
      },
      TINY_PNG,
    )
    expect(emitted[0].filename).toBe('static/media/hero.png')

    stubLoader.call(
      {
        rootContext: resolve(PACKAGE_DIR, 'src'),
        resourcePath: resolve(PACKAGE_DIR, 'shared/icon.png'),
        getOptions: () => ({
          filename: 'static/media/[path][name].[hash:8].[ext]',
          disableStaticImages: true,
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

  it('defaults to flat content-hashed filenames and never leaks Windows drive letters or .. across drives', () => {
    const emitted: Array<{ filename: string; content: Buffer }> = []

    // Default template (no filename option) with cross-drive Windows paths
    const defaultCode = stubLoader.call(
      {
        rootContext: 'C:\\app',
        resourcePath: 'D:\\ui\\logo.png',
        getOptions: () => ({ disableStaticImages: false }),
        emitFile(filename: string, content: Buffer) {
          emitted.push({ filename, content })
        },
      },
      TINY_PNG,
    )
    expect(emitted[0].filename).toMatch(
      /^static\/media\/logo\.[a-f0-9]{8}\.png$/,
    )
    expect(emitted[0].filename).not.toContain(':')
    expect(emitted[0].filename).not.toContain('..')
    expect(evalDefaultExport(defaultCode)).toMatchObject({
      src: emitted[0].filename,
      width: 1,
      height: 1,
    })

    // Explicit `[path]` template across Windows drives also omits drive prefix
    stubLoader.call(
      {
        rootContext: 'C:\\app',
        resourcePath: 'D:\\ui\\logo.png',
        getOptions: () => ({
          filename: 'static/media/[path][name].[contenthash:8][ext]',
          disableStaticImages: true,
        }),
        emitFile(filename: string, content: Buffer) {
          emitted.push({ filename, content })
        },
      },
      TINY_PNG,
    )
    expect(emitted[1].filename).toMatch(
      /^static\/media\/logo\.[a-f0-9]{8}\.png$/,
    )
    expect(emitted[1].filename).not.toContain(':')
    expect(emitted[1].filename).not.toContain('..')
  })
})
