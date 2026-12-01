// Adapted from @storybook/nextjs/src/next-image-loader-stub.ts
/**
 * Resolves static image imports (`import img from './x.png'`) to a
 * `StaticImageData` object (`{ src, height, width, blurDataURL }`) matching
 * upstream `@storybook/nextjs`, or a bare URL string when
 * `images.disableStaticImages` is enabled.
 *
 * Ships uncompiled; resolves `next/dist/compiled/image-size` and
 * `next/dist/compiled/loader-utils3` rooted at `projectDir`.
 */
const { createRequire } = require('node:module')
const path = require('node:path')

const helpersCache = new Map()

function loadNextImageHelpers(projectDir) {
  const cacheKey = projectDir || ''
  if (helpersCache.has(cacheKey)) {
    return helpersCache.get(cacheKey)
  }

  let projectRequire = null
  if (projectDir) {
    try {
      projectRequire = createRequire(path.join(projectDir, 'package.json'))
    } catch {
      projectRequire = null
    }
  }

  const loadDep = (specifier) => {
    if (projectRequire) {
      try {
        return projectRequire(specifier)
      } catch {
        // Fall through to local require
      }
    }
    return require(specifier)
  }

  const { imageSize } = loadDep('next/dist/compiled/image-size')
  const { interpolateName } = loadDep('next/dist/compiled/loader-utils3')
  const helpers = { imageSize, interpolateName }
  helpersCache.set(cacheKey, helpers)
  return helpers
}

const nextImageLoaderStub = function NextImageLoader(content) {
  const { filename, disableStaticImages, projectDir } = this.getOptions() || {}
  const resolvedProjectDir = projectDir || this.rootContext
  const { imageSize, interpolateName } =
    loadNextImageHelpers(resolvedProjectDir)

  const opts = { context: this.rootContext, content }
  const outputPath = interpolateName(
    this,
    filename.replace('[ext]', '.[ext]'),
    opts,
  )
  const normalizedPath = outputPath.replaceAll('\\', '/')

  this.emitFile(normalizedPath, content)

  const srcExpr = `(typeof __webpack_public_path__ === 'string' ? __webpack_public_path__ : '') + ${JSON.stringify(normalizedPath)}`

  if (disableStaticImages) {
    return `const src = ${srcExpr}; export default src;`
  }

  const { width, height } = imageSize(content)

  return `const src = ${srcExpr}; export default { src, height: ${JSON.stringify(height)}, width: ${JSON.stringify(width)}, blurDataURL: src };`
}

nextImageLoaderStub.raw = true

module.exports = nextImageLoaderStub
