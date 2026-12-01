/**
 * Port of `@storybook/nextjs`'s `storybook-nextjs-font-loader` for Rsbuild.
 *
 * `next-swc` rewrites `next/font/*` calls into synthetic
 * `next/font/{google,local}/target.css?{json}` imports. This loader turns those
 * synthetic modules into JS that injects `@font-face` + utility class styles
 * into `document.head` at runtime and exports `{ className, style, variable }`.
 *
 * Local font files are resolved relative to the calling file, read, emitted via
 * `this.emitFile('static/media/<name>.<hash>.<ext>', content)`, and referenced
 * through `__webpack_public_path__` so both dev server and static builds
 * (including subpath deployments) serve fonts with HTTP 200.
 *
 * Ships uncompiled; resolves `next/dist/compiled/*` from `projectDir`.
 */
const fs = require('node:fs')
const { createRequire } = require('node:module')
const path = require('node:path')
const { promisify } = require('node:util')

const GOOGLE_FONT_CONTEXT_RE = /(^|[\\/])next[\\/]font[\\/]google$/
const LOCAL_FONT_CONTEXT_RE = /(^|[\\/])next[\\/]font[\\/]local$/
const FONT_BASE_PLACEHOLDER = '__SB_FONT_BASE__'

const cssCache = new Map()

function createNextDepLoader(projectDir) {
  let projectRequire = null
  if (projectDir) {
    try {
      projectRequire = createRequire(path.join(projectDir, 'package.json'))
    } catch {
      projectRequire = null
    }
  }
  return function loadNextDep(specifier) {
    if (projectRequire) {
      try {
        return projectRequire(specifier)
      } catch {
        // Fall through to local require
      }
    }
    return require(specifier)
  }
}

async function getGoogleFontFaceDeclarations(options, isDev, loadNextDep) {
  const { validateGoogleFontFunctionCall } = loadNextDep(
    'next/dist/compiled/@next/font/dist/google/validate-google-font-function-call.js',
  )
  const { getFontAxes } = loadNextDep(
    'next/dist/compiled/@next/font/dist/google/get-font-axes.js',
  )
  const { getGoogleFontsUrl } = loadNextDep(
    'next/dist/compiled/@next/font/dist/google/get-google-fonts-url.js',
  )
  const { fetchCSSFromGoogleFonts } = loadNextDep(
    'next/dist/compiled/@next/font/dist/google/fetch-css-from-google-fonts.js',
  )
  const loaderUtils = loadNextDep('next/dist/compiled/loader-utils3/index.js')

  const {
    fontFamily,
    weights,
    styles,
    selectedVariableAxes,
    display,
    variable,
  } = validateGoogleFontFunctionCall(options.fontFamily, options.props)

  const fontAxes = getFontAxes(
    fontFamily,
    weights,
    styles,
    selectedVariableAxes,
  )
  const url = getGoogleFontsUrl(fontFamily, fontAxes, display)

  try {
    let fontFaceCSS = cssCache.get(url)
    if (fontFaceCSS === undefined) {
      fontFaceCSS = await fetchCSSFromGoogleFonts(url, fontFamily, isDev).catch(
        () => null,
      )
      if (fontFaceCSS !== null) {
        cssCache.set(url, fontFaceCSS)
      }
    }
    if (fontFaceCSS === null) {
      throw new Error(`Failed to fetch \`${fontFamily}\` from Google Fonts.`)
    }

    const fontFaceId = loaderUtils.getHashDigest(url, 'md5', 'hex', 6)
    const classNamesId = variable
      ? loaderUtils.getHashDigest(
          Buffer.from(JSON.stringify({ url, variable })),
          'md5',
          'hex',
          6,
        )
      : fontFaceId

    return {
      id: fontFaceId,
      classNamesId,
      fontFamily,
      fontFaceCSS,
      weights,
      styles,
      variable,
    }
  } catch (error) {
    throw new Error(
      `Failed to download \`${fontFamily}\` from Google Fonts (${url}): ${
        error?.message ?? error
      }`,
      { cause: error },
    )
  }
}

async function resolveFontFile(loaderContext, issuerDir, relPath) {
  if (typeof loaderContext.resolve === 'function') {
    try {
      return await promisify(loaderContext.resolve.bind(loaderContext))(
        issuerDir,
        relPath,
      )
    } catch {
      // Fall back to direct path resolution
    }
  }
  return path.resolve(issuerDir, relPath)
}

async function readFontFile(loaderContext, resolvedPath) {
  if (loaderContext.fs && typeof loaderContext.fs.readFile === 'function') {
    return promisify(loaderContext.fs.readFile.bind(loaderContext.fs))(
      resolvedPath,
    )
  }
  return fs.promises.readFile(resolvedPath)
}

async function getLocalFontFaceDeclarations(
  options,
  loaderContext,
  projectDir,
  loadNextDep,
) {
  const { validateLocalFontFunctionCall } = loadNextDep(
    'next/dist/compiled/@next/font/dist/local/validate-local-font-function-call.js',
  )
  const loaderUtils = loadNextDep('next/dist/compiled/loader-utils3/index.js')

  const {
    src,
    display,
    weight,
    style,
    variable,
    declarations = [],
  } = validateLocalFontFunctionCall('', options.props)

  const issuerDir = path.dirname(path.resolve(projectDir, options.filename))

  const id = `font-${loaderUtils.getHashDigest(
    Buffer.from(
      JSON.stringify({
        filename: options.filename,
        src,
        display,
        weight,
        style,
        variable,
        declarations,
      }),
    ),
    'md5',
    'hex',
    6,
  )}`

  const hasCustomFontFamily = declarations.some(
    ({ prop }) => prop === 'font-family',
  )
  const fontDeclarations = declarations
    .map(({ prop, value }) => `${prop}: ${value};`)
    .join('\n')

  const fontFaces = await Promise.all(
    src.map(async (font) => {
      const resolved = await resolveFontFile(
        loaderContext,
        issuerDir,
        font.path,
      )
      if (typeof loaderContext.addDependency === 'function') {
        loaderContext.addDependency(resolved)
      }
      const content = await readFontFile(loaderContext, resolved)
      const baseName = path.basename(resolved, path.extname(resolved))
      const hash = loaderUtils.getHashDigest(content, 'md5', 'hex', 8)
      const emittedPath = `static/media/${baseName}.${hash}.${font.ext}`

      if (typeof loaderContext.emitFile === 'function') {
        loaderContext.emitFile(emittedPath, content)
      }

      const fontWeight = font.weight ?? weight
      const fontStyle = font.style ?? style

      return [
        '@font-face {',
        hasCustomFontFamily ? '' : `  font-family: ${id};`,
        `  src: url("${FONT_BASE_PLACEHOLDER}${emittedPath}") format('${font.format}');`,
        `  font-display: ${display};`,
        fontWeight ? `  font-weight: ${fontWeight};` : '',
        fontStyle ? `  font-style: ${fontStyle};` : '',
        fontDeclarations,
        '}',
      ]
        .filter(Boolean)
        .join('\n')
    }),
  )

  const singleWeight = src.length === 1 ? (src[0].weight ?? weight) : weight
  const singleStyle = src.length === 1 ? (src[0].style ?? style) : style

  return {
    id,
    fontFamily: id,
    fontFaceCSS: fontFaces.join('\n'),
    weights: singleWeight ? [String(singleWeight)] : [],
    styles: singleStyle ? [String(singleStyle)] : [],
    variable,
  }
}

function isNextCSSPropertyValid(prop) {
  return prop.length === 1 && prop[0] !== 'variable'
}

function getClassName({ styles, weights, fontFamily }) {
  const font = fontFamily.replaceAll(' ', '-').toLowerCase()
  const style = isNextCSSPropertyValid(styles) ? styles[0] : null
  const weight = isNextCSSPropertyValid(weights)
    ? weights[0]?.replaceAll(' ', '-')
    : null
  return `${font}${style ? `-${style}` : ''}${weight ? `-${weight}` : ''}`
}

function getStylesObj({ styles, weights, fontFamily }) {
  return {
    fontFamily,
    ...(isNextCSSPropertyValid(styles) ? { fontStyle: styles[0] } : {}),
    ...(isNextCSSPropertyValid(weights) ? { fontWeight: weights[0] } : {}),
  }
}

/**
 * `font-display: optional` blocks Storybook from showing the font because the
 * `@font-face` is injected after first paint; swap to `block` so it renders.
 */
function changeFontDisplayToSwap(css) {
  return css.replaceAll('font-display: optional;', 'font-display: block;')
}

function getCSSMeta(options) {
  const className = getClassName(options)
  const style = getStylesObj(options)
  const variableClassName = `__variable_${className}`

  const classNamesCSS = `
    .${className} {
      font-family: ${options.fontFamily};
      ${isNextCSSPropertyValid(options.styles) ? `font-style: ${options.styles[0]};` : ''}
      ${
        isNextCSSPropertyValid(options.weights) &&
        !options.weights[0]?.includes(' ')
          ? `font-weight: ${options.weights[0]};`
          : ''
      }
    }

    ${
      options.variable
        ? `.${variableClassName} { ${options.variable}: '${options.fontFamily}'; }`
        : ''
    }
  `

  return {
    className,
    fontFaceCSS: changeFontDisplayToSwap(options.fontFaceCSS),
    classNamesCSS,
    style,
    ...(options.variable ? { variableClassName } : {}),
  }
}

function setFontDeclarationsInHead({
  id,
  classNamesId = id,
  fontFaceCSS,
  classNamesCSS,
}) {
  const styleId = JSON.stringify(`font-face-${id}`)
  const classNamesStyleId = JSON.stringify(`classnames-${classNamesId}`)
  const fontFaceExpr = fontFaceCSS.includes(FONT_BASE_PLACEHOLDER)
    ? `${JSON.stringify(fontFaceCSS)}.replaceAll(${JSON.stringify(FONT_BASE_PLACEHOLDER)}, (typeof __webpack_public_path__ === 'string' && __webpack_public_path__) || './')`
    : JSON.stringify(fontFaceCSS)

  return `
    if (typeof document !== 'undefined') {
      const fontDeclarations = ${fontFaceExpr};
      let style = document.getElementById(${styleId});
      if (!style) {
        style = document.createElement('style');
        style.setAttribute('id', ${styleId});
        style.innerHTML = fontDeclarations;
        document.head.appendChild(style);
      } else if (style.innerHTML !== fontDeclarations) {
        style.innerHTML = fontDeclarations;
      }

      const classNamesCSS = ${JSON.stringify(classNamesCSS)};
      let classNamesStyle = document.getElementById(${classNamesStyleId});
      if (!classNamesStyle) {
        classNamesStyle = document.createElement('style');
        classNamesStyle.setAttribute('id', ${classNamesStyleId});
        classNamesStyle.innerHTML = classNamesCSS;
        document.head.appendChild(classNamesStyle);
      } else if (classNamesStyle.innerHTML !== classNamesCSS) {
        classNamesStyle.innerHTML = classNamesCSS;
      }
    }
  `
}

module.exports = async function storybookNextjsFontLoader() {
  const importQuery = JSON.parse(this.resourceQuery.slice(1))
  const loaderOptions =
    typeof this.getOptions === 'function' ? this.getOptions() || {} : {}
  const projectDir =
    loaderOptions.projectDir || this.rootContext || process.cwd()
  const loadNextDep = createNextDepLoader(projectDir)

  const options = {
    filename: importQuery.path,
    fontFamily: importQuery.import,
    props: importQuery.arguments[0],
  }

  let fontFaceDeclaration

  if (GOOGLE_FONT_CONTEXT_RE.test(this.context)) {
    fontFaceDeclaration = await getGoogleFontFaceDeclarations(
      options,
      this.mode === 'development',
      loadNextDep,
    )
  } else if (LOCAL_FONT_CONTEXT_RE.test(this.context)) {
    fontFaceDeclaration = await getLocalFontFaceDeclarations(
      options,
      this,
      projectDir,
      loadNextDep,
    )
  }

  if (typeof fontFaceDeclaration !== 'undefined') {
    const cssMeta = getCSSMeta(fontFaceDeclaration)
    const exported = {
      className: cssMeta.className,
      style: cssMeta.style,
      ...(cssMeta.variableClassName
        ? { variable: cssMeta.variableClassName }
        : {}),
    }
    return `
    ${setFontDeclarationsInHead({
      fontFaceCSS: cssMeta.fontFaceCSS,
      id: fontFaceDeclaration.id,
      classNamesId: fontFaceDeclaration.classNamesId,
      classNamesCSS: cssMeta.classNamesCSS,
    })}

    module.exports = ${JSON.stringify(exported)};
    `
  }

  return `module.exports = {}`
}
