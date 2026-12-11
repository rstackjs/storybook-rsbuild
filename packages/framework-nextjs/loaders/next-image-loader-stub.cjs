// Adapted from @storybook/nextjs/src/next-image-loader-stub.ts
/**
 * Resolves static image imports (`import img from './x.png'`) to a
 * `StaticImageData` object (`{ src, height, width, blurDataURL }`) matching
 * upstream `@storybook/nextjs`, or a bare URL string when
 * `images.disableStaticImages` is enabled.
 *
 * Ships uncompiled; resolves `next/dist/compiled/image-size` rooted at
 * `projectDir`.
 */
const crypto = require('node:crypto')
const { createRequire } = require('node:module')
const path = require('node:path')

const imageSizeCache = new Map()

function loadImageSize(projectDir) {
  const cacheKey = projectDir || ''
  if (imageSizeCache.has(cacheKey)) {
    return imageSizeCache.get(cacheKey)
  }

  let projectRequire = null
  if (projectDir) {
    try {
      projectRequire = createRequire(path.join(projectDir, 'package.json'))
    } catch {
      projectRequire = null
    }
  }

  let mod
  if (projectRequire) {
    try {
      mod = projectRequire('next/dist/compiled/image-size')
    } catch {
      mod = require('next/dist/compiled/image-size')
    }
  } else {
    mod = require('next/dist/compiled/image-size')
  }

  const impl = mod.imageSize || mod.default || mod
  imageSizeCache.set(cacheKey, impl)
  return impl
}

function interpolateAssetName(loaderContext, template, content) {
  const resourcePath = loaderContext.resourcePath || ''
  const context = loaderContext.rootContext || process.cwd()
  const extWithDot = path.extname(resourcePath)
  const ext = extWithDot ? extWithDot.slice(1) : ''
  const name = path.basename(resourcePath, extWithDot)

  let dirPrefix = ''
  if (resourcePath) {
    const relDir = path
      .relative(context, path.dirname(resourcePath))
      .replaceAll('\\', '/')
    if (relDir && relDir !== '.') {
      const safeDir = relDir
        .split('/')
        .map((seg) => (seg === '..' ? '_' : seg))
        .join('/')
      dirPrefix = safeDir.endsWith('/') ? safeDir : `${safeDir}/`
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

  return template
    .replaceAll('[path]', () => dirPrefix)
    .replaceAll('[name]', () => name)
    .replace(/\.?\[ext\]/g, () => (ext ? `.${ext}` : ''))
    .replace(/\[(?:content)?hash(?::(\d+))?\]/g, (_match, len) => getHash(len))
}

const nextImageLoaderStub = function NextImageLoader(content) {
  const { filename, disableStaticImages, projectDir } = this.getOptions() || {}
  const resolvedProjectDir = projectDir || this.rootContext
  const normalizedPath = interpolateAssetName(this, filename, content)

  this.emitFile(normalizedPath, content)

  const srcExpr = `(typeof __webpack_public_path__ === 'string' ? __webpack_public_path__ : '') + ${JSON.stringify(normalizedPath)}`

  if (disableStaticImages) {
    return `const src = ${srcExpr}; export default src;`
  }

  const imageSize = loadImageSize(resolvedProjectDir)
  const { width, height } = imageSize(content)

  return `const src = ${srcExpr}; export default { src, height: ${JSON.stringify(height)}, width: ${JSON.stringify(width)}, blurDataURL: src };`
}

nextImageLoaderStub.raw = true

module.exports = nextImageLoaderStub
