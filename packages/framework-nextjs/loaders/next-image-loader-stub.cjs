// Adapted from @storybook/nextjs/src/next-image-loader-stub.ts
/**
 * Resolves static image imports (`import img from './x.png'`) to a
 * `StaticImageData` object (`{ src, height, width, blurDataURL }`) matching
 * upstream `@storybook/nextjs`, or a bare URL string when
 * `images.disableStaticImages` is enabled.
 *
 * Uses a self-contained binary header reader (PNG, JPEG, GIF, WebP, AVIF, BMP,
 * ICO) with zero `next/dist/compiled/*` dependencies.
 */
const crypto = require('node:crypto')
const path = require('node:path')

function readPngDimensions(buf) {
  if (
    buf.length < 24 ||
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47 ||
    buf[4] !== 0x0d ||
    buf[5] !== 0x0a ||
    buf[6] !== 0x1a ||
    buf[7] !== 0x0a
  ) {
    return null
  }
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  }
}

function readGifDimensions(buf) {
  if (buf.length < 10) return null
  const sig = buf.toString('ascii', 0, 6)
  if (sig !== 'GIF87a' && sig !== 'GIF89a') return null
  return {
    width: buf.readUInt16LE(6),
    height: buf.readUInt16LE(8),
  }
}

function readBmpDimensions(buf) {
  if (buf.length < 22 || buf[0] !== 0x42 || buf[1] !== 0x4d) return null
  const dibSize = buf.readUInt32LE(14)
  if (dibSize === 12) {
    return {
      width: buf.readUInt16LE(18),
      height: buf.readUInt16LE(20),
    }
  }
  if (buf.length < 26) return null
  return {
    width: buf.readInt32LE(18),
    height: Math.abs(buf.readInt32LE(22)),
  }
}

function readIcoDimensions(buf) {
  if (buf.length < 22) return null
  if (buf.readUInt16LE(0) !== 0 || buf.readUInt16LE(2) !== 1) return null
  const count = buf.readUInt16LE(4)
  if (count === 0 || buf.length < 6 + count * 16) return null

  let best = null
  for (let i = 0; i < count; i++) {
    const offset = 6 + i * 16
    const width = buf[offset] || 256
    const height = buf[offset + 1] || 256
    if (!best || width * height > best.width * best.height) {
      best = { width, height }
    }
  }
  return best
}

function readWebpDimensions(buf) {
  if (
    buf.length < 30 ||
    buf.toString('ascii', 0, 4) !== 'RIFF' ||
    buf.toString('ascii', 8, 12) !== 'WEBP'
  ) {
    return null
  }
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8X') {
    const width = (buf[24] | (buf[25] << 8) | (buf[26] << 16)) + 1
    const height = (buf[27] | (buf[28] << 8) | (buf[29] << 16)) + 1
    return { width, height }
  }
  if (chunk === 'VP8L' && buf[20] === 0x2f) {
    const bits = buf.readUInt32LE(21)
    return {
      width: (bits & 0x3fff) + 1,
      height: ((bits >> 14) & 0x3fff) + 1,
    }
  }
  if (
    chunk === 'VP8 ' &&
    buf[23] === 0x9d &&
    buf[24] === 0x01 &&
    buf[25] === 0x2a
  ) {
    return {
      width: buf.readUInt16LE(26) & 0x3fff,
      height: buf.readUInt16LE(28) & 0x3fff,
    }
  }
  return null
}

function isJpegSofMarker(marker) {
  return (
    (marker >= 0xc0 && marker <= 0xc3) ||
    (marker >= 0xc5 && marker <= 0xc7) ||
    (marker >= 0xc9 && marker <= 0xcb) ||
    (marker >= 0xcd && marker <= 0xcf)
  )
}

function readJpegDimensions(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null
  let pos = 2
  while (pos + 1 < buf.length) {
    if (buf[pos] !== 0xff) {
      pos++
      continue
    }
    while (pos < buf.length && buf[pos] === 0xff) pos++
    if (pos >= buf.length) break
    const marker = buf[pos++]

    // Standalone markers without a length field (SOI, EOI, RST0-RST7, TEM)
    if (
      marker === 0x01 ||
      marker === 0xd8 ||
      marker === 0xd9 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      continue
    }

    if (pos + 2 > buf.length) break
    const length = buf.readUInt16BE(pos)
    if (length < 2) break

    if (isJpegSofMarker(marker)) {
      if (length < 7 || pos + length > buf.length) break
      return {
        height: buf.readUInt16BE(pos + 3),
        width: buf.readUInt16BE(pos + 5),
      }
    }

    pos += length
  }
  return null
}

const AVIF_BRANDS = new Set(['avif', 'avis', 'mif1', 'msf1', 'heic', 'heix'])
const MAX_ISOBMFF_DEPTH = 16

function scanIsoBmffForIspe(buf, start, end, state, depth = 0) {
  if (depth >= MAX_ISOBMFF_DEPTH) return
  let pos = start
  while (pos + 8 <= end) {
    let size = buf.readUInt32BE(pos)
    const type = buf.toString('ascii', pos + 4, pos + 8)
    let headerSize = 8
    if (size === 1) {
      if (pos + 16 > end) break
      size = Number(buf.readBigUInt64BE(pos + 8))
      headerSize = 16
    } else if (size === 0) {
      size = end - pos
    }
    if (size < headerSize || pos + size > end) break

    const bodyStart = pos + headerSize
    const boxEnd = pos + size

    if (type === 'ispe' && bodyStart + 12 <= boxEnd) {
      const width = buf.readUInt32BE(bodyStart + 4)
      const height = buf.readUInt32BE(bodyStart + 8)
      if (
        width > 0 &&
        height > 0 &&
        (!state.best || width * height > state.best.width * state.best.height)
      ) {
        state.best = { width, height }
      }
    } else if (type === 'irot' && bodyStart + 1 <= boxEnd) {
      state.rotation = buf[bodyStart] & 0x03
    } else if (type === 'meta' && bodyStart + 4 <= boxEnd) {
      scanIsoBmffForIspe(buf, bodyStart + 4, boxEnd, state, depth + 1)
    } else if (type === 'iprp' || type === 'ipco') {
      scanIsoBmffForIspe(buf, bodyStart, boxEnd, state, depth + 1)
    }

    pos = boxEnd
  }
}

function readAvifDimensions(buf) {
  if (buf.length < 16 || buf.toString('ascii', 4, 8) !== 'ftyp') return null
  const ftypSize = buf.readUInt32BE(0)
  if (ftypSize < 16 || ftypSize > buf.length) return null

  const majorBrand = buf.toString('ascii', 8, 12)
  let isAvif = AVIF_BRANDS.has(majorBrand)
  for (let p = 16; !isAvif && p + 4 <= ftypSize; p += 4) {
    if (AVIF_BRANDS.has(buf.toString('ascii', p, p + 4))) {
      isAvif = true
    }
  }
  if (!isAvif) return null

  const state = { best: null, rotation: 0 }
  scanIsoBmffForIspe(buf, ftypSize, buf.length, state)
  if (!state.best) return null

  if (state.rotation === 1 || state.rotation === 3) {
    return { width: state.best.height, height: state.best.width }
  }
  return state.best
}

function readImageDimensions(content, resourcePath) {
  const buf = Buffer.isBuffer(content) ? content : Buffer.from(content ?? '')
  const dims =
    readPngDimensions(buf) ||
    readJpegDimensions(buf) ||
    readGifDimensions(buf) ||
    readWebpDimensions(buf) ||
    readAvifDimensions(buf) ||
    readBmpDimensions(buf) ||
    readIcoDimensions(buf)

  if (!dims || dims.width <= 0 || dims.height <= 0) {
    throw new Error(
      `Unsupported or corrupt image file${resourcePath ? `: ${resourcePath}` : ''}`,
    )
  }
  return dims
}

const DEFAULT_IMAGE_FILENAME = 'static/media/[name].[contenthash:8][ext]'
const WIN_DRIVE_RE = /^([a-zA-Z]):\//

function splitDrive(posixPath) {
  const match = WIN_DRIVE_RE.exec(posixPath)
  return match
    ? { drive: match[1].toLowerCase(), rest: posixPath.slice(2) }
    : { drive: null, rest: posixPath }
}

function interpolateAssetName(loaderContext, template, content) {
  const effectiveTemplate = template || DEFAULT_IMAGE_FILENAME
  const rawResource = (loaderContext.resourcePath || '').replaceAll('\\', '/')
  const rawContext = (loaderContext.rootContext || process.cwd()).replaceAll(
    '\\',
    '/',
  )
  const extWithDot = path.posix.extname(rawResource)
  const ext = extWithDot ? extWithDot.slice(1) : ''
  const name = path.posix.basename(rawResource, extWithDot)

  let dirPrefix = ''
  if (rawResource && effectiveTemplate.includes('[path]')) {
    const res = splitDrive(rawResource)
    const ctx = splitDrive(rawContext)
    // Cross-drive Windows paths (e.g. C:\app vs D:\ui\logo.png) have no safe
    // relative directory prefix; omit dirPrefix instead of emitting `D:/...`.
    if (res.drive === ctx.drive) {
      const relDir = path.posix.relative(ctx.rest, path.posix.dirname(res.rest))
      if (relDir && relDir !== '.' && !relDir.startsWith('/')) {
        const safeDir = relDir
          .split('/')
          .map((seg) => (seg === '..' ? '_' : seg.replaceAll(':', '_')))
          .filter(Boolean)
          .join('/')
        if (safeDir) {
          dirPrefix = `${safeDir}/`
        }
      }
    }
  }

  let fullHash
  const getHash = (len) => {
    if (!fullHash) {
      fullHash = crypto
        .createHash('md5')
        .update(content ?? '')
        .digest('hex')
    }
    return len ? fullHash.slice(0, Number(len)) : fullHash
  }

  return effectiveTemplate
    .replaceAll('[path]', () => dirPrefix)
    .replaceAll('[name]', () => name)
    .replace(/\.?\[ext\]/g, () => (ext ? `.${ext}` : ''))
    .replace(/\[(?:content)?hash(?::(\d+))?\]/g, (_match, len) => getHash(len))
}

const nextImageLoaderStub = function NextImageLoader(content) {
  const { filename, disableStaticImages } = this.getOptions() || {}
  const normalizedPath = interpolateAssetName(this, filename, content)

  this.emitFile(normalizedPath, content)

  const srcExpr = `(typeof __webpack_public_path__ === 'string' ? __webpack_public_path__ : '') + ${JSON.stringify(normalizedPath)}`

  if (disableStaticImages) {
    return `const src = ${srcExpr}; export default src;`
  }

  const { width, height } = readImageDimensions(content, this.resourcePath)

  return `const src = ${srcExpr}; export default { src, height: ${JSON.stringify(height)}, width: ${JSON.stringify(width)}, blurDataURL: src };`
}

nextImageLoaderStub.raw = true

module.exports = nextImageLoaderStub
