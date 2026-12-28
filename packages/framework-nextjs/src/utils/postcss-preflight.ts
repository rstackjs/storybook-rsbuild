import { readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import type * as TS from 'typescript'

const POSTCSS_DOCS_URL =
  'https://storybook.rsbuild.rs/guide/framework/nextjs#postcss--tailwind-css'
const SCRIPT_EXTS = ['ts', 'cts', 'mts', 'js', 'cjs', 'mjs'] as const
const POSTCSS_CONFIG_FILES = [
  'package.json',
  '.postcssrc',
  '.postcssrc.json',
  '.postcssrc.yaml',
  '.postcssrc.yml',
  ...SCRIPT_EXTS.map((e) => `.postcssrc.${e}`),
  ...SCRIPT_EXTS.map((e) => `postcss.config.${e}`),
]
const JSON_FILES = new Set(['package.json', '.postcssrc', '.postcssrc.json'])
const YAML_EXTS = new Set(['.yaml', '.yml'])
const CJS_EXTS = new Set(['.cjs', '.cts'])
const UNEVALUABLE = Symbol('unevaluable')

export interface StringPluginEntry {
  name: string
  options: unknown
}

export interface CheckPostcssConfigOptions {
  stopDir?: string
}

const isFileSync = (p: string) => {
  try {
    return statSync(p).isFile()
  } catch {
    return false
  }
}

const dedupeEntries = (entries: StringPluginEntry[]) => {
  const seen = new Set<string>()
  return entries.filter((e) => !seen.has(e.name) && Boolean(seen.add(e.name)))
}

/** Mirrors `@rsbuild/core` >= 2.3's `findWorkspaceRoot` (`2.2.x` omitted `stopDir`). */
export function findWorkspaceRoot(root: string): string {
  const start = resolve(root)
  let pkgRoot: string | undefined
  for (let cur = start; ;) {
    if (
      isFileSync(join(cur, 'pnpm-workspace.yaml')) ||
      isFileSync(join(cur, 'lerna.json'))
    ) {
      return cur
    }
    const pkgPath = join(cur, 'package.json')
    if (isFileSync(pkgPath)) {
      pkgRoot ??= cur
      try {
        if (JSON.parse(readFileSync(pkgPath, 'utf8'))?.workspaces) return cur
      } catch {
        // Ignore malformed package.json while probing
      }
    }
    const parent = dirname(cur)
    if (parent === cur) return pkgRoot ?? start
    cur = parent
  }
}

/** Extract Next.js array-of-strings / tuple entries from a parsed PostCSS config object. */
export function extractStringPluginEntries(
  config: unknown,
): StringPluginEntry[] {
  const plugins =
    config && typeof config === 'object'
      ? (config as { plugins?: unknown }).plugins
      : undefined
  if (!Array.isArray(plugins)) return []
  const out: StringPluginEntry[] = []
  for (const item of plugins) {
    if (typeof item === 'string') out.push({ name: item, options: {} })
    else if (Array.isArray(item) && typeof item[0] === 'string') {
      out.push({ name: item[0], options: item[1] ?? {} })
    }
  }
  return dedupeEntries(out)
}

/** Locate nearest non-empty PostCSS config walking up to `stopDir` (matching `lilconfig`). */
export function findPostcssConfig(
  startDir: string,
  stopDir: string = findWorkspaceRoot(startDir),
): string | null {
  const stop = resolve(stopDir)
  for (let cur = resolve(startDir); ;) {
    for (const file of POSTCSS_CONFIG_FILES) {
      const candidate = join(cur, file)
      if (!isFileSync(candidate)) continue
      try {
        const text = readFileSync(candidate, 'utf8')
        if (file === 'package.json') {
          const pkg = JSON.parse(text)
          if (pkg && typeof pkg === 'object' && pkg.postcss) return candidate
          continue
        }
        if (text.trim() !== '') return candidate
      } catch {
        // Skip unreadable or malformed candidate
      }
    }
    const parent = dirname(cur)
    if (cur === stop || parent === cur) return null
    cur = parent
  }
}

function formatObjectSyntaxFix(
  configPath: string,
  entries: StringPluginEntry[],
  exportSyntax?: 'esm' | 'cjs',
): string {
  const fileName = basename(configPath)
  const ext = extname(configPath)
  const fmtVal = (v: unknown, indent: string) =>
    (JSON.stringify(v, null, 2) ?? '{}').replaceAll('\n', `\n${indent}`)
  const fmtJson = (indent: string) =>
    entries
      .map(
        (e) =>
          `${indent}${JSON.stringify(e.name)}: ${fmtVal(e.options, indent)}`,
      )
      .join(',\n')

  if (fileName === 'package.json') {
    return `{\n  "postcss": {\n    "plugins": {\n${fmtJson('      ')}\n    }\n  }\n}`
  }
  if (JSON_FILES.has(fileName)) {
    return `{\n  "plugins": {\n${fmtJson('    ')}\n  }\n}`
  }
  const body = entries
    .map((e) => `    '${e.name}': ${fmtVal(e.options, '    ')},`)
    .join('\n')
  const head =
    exportSyntax === 'cjs' || CJS_EXTS.has(ext)
      ? 'module.exports = {'
      : 'export default {'
  return `${head}\n  plugins: {\n${body}\n  },\n}`
}

/**
 * TypeScript 7 ships a version-only JS entry (`{ version, versionMajorMinor }`)
 * without `createSourceFile` / `ScriptTarget`. Feature-detect the compiler AST
 * surface so TS 7 installs skip JS/TS static preflight cleanly instead of crashing.
 */
function isTypeScriptAstSupported(ts: unknown): ts is typeof TS {
  if (!ts || typeof ts !== 'object') return false
  const candidate = ts as Partial<typeof TS>
  return (
    typeof candidate.createSourceFile === 'function' &&
    candidate.ScriptTarget?.Latest !== undefined &&
    candidate.ScriptKind?.TS !== undefined &&
    candidate.ScriptKind?.JS !== undefined &&
    candidate.SyntaxKind !== undefined &&
    candidate.NodeFlags?.Const !== undefined
  )
}

let cachedTs: typeof TS | null | undefined
async function loadTypeScript(): Promise<typeof TS | null> {
  if (cachedTs === undefined) {
    try {
      const mod = await import('typescript')
      const candidate = mod.default ?? mod
      cachedTs = isTypeScriptAstSupported(candidate) ? candidate : null
    } catch {
      cachedTs = null
    }
  }
  return cachedTs
}

// --- Pure static JS/TS AST helpers (strictly sound Forms A & B only) ---

interface StaticInspectionResult {
  entries: StringPluginEntry[]
  complete: boolean
  exportSyntax?: 'esm' | 'cjs'
}

const EMPTY_INSPECTION: StaticInspectionResult = { entries: [], complete: true }

function unwrapTs(ts: typeof TS, expr: TS.Expression): TS.Expression {
  let n = expr
  while (
    ts.isParenthesizedExpression(n) ||
    ts.isAsExpression(n) ||
    ts.isSatisfiesExpression(n) ||
    ts.isTypeAssertionExpression(n) ||
    ts.isNonNullExpression(n)
  ) {
    n = n.expression
  }
  return n
}

const staticName = (ts: typeof TS, name: TS.PropertyName) =>
  ts.isIdentifier(name) ||
  ts.isStringLiteral(name) ||
  ts.isNoSubstitutionTemplateLiteral(name)
    ? name.text
    : null

function evalPureLiteral(
  ts: typeof TS,
  expr: TS.Expression,
  depth = 0,
): unknown {
  if (depth > 8) return UNEVALUABLE
  const n = unwrapTs(ts, expr)
  if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n))
    return n.text
  if (ts.isNumericLiteral(n)) return Number(n.text)
  if (n.kind === ts.SyntaxKind.TrueKeyword) return true
  if (n.kind === ts.SyntaxKind.FalseKeyword) return false
  if (n.kind === ts.SyntaxKind.NullKeyword) return null
  if (
    ts.isPrefixUnaryExpression(n) &&
    (n.operator === ts.SyntaxKind.MinusToken ||
      n.operator === ts.SyntaxKind.PlusToken)
  ) {
    const v = evalPureLiteral(ts, n.operand, depth + 1)
    if (typeof v === 'number') {
      return n.operator === ts.SyntaxKind.MinusToken ? -v : +v
    }
  }
  if (ts.isArrayLiteralExpression(n)) {
    const out = n.elements.map((el) =>
      ts.isSpreadElement(el) ? UNEVALUABLE : evalPureLiteral(ts, el, depth + 1),
    )
    return out.includes(UNEVALUABLE) ? UNEVALUABLE : out
  }
  if (ts.isObjectLiteralExpression(n)) {
    const obj: Record<string, unknown> = {}
    for (const p of n.properties) {
      const k = ts.isPropertyAssignment(p) ? staticName(ts, p.name) : null
      const v =
        k !== null && ts.isPropertyAssignment(p)
          ? evalPureLiteral(ts, p.initializer, depth + 1)
          : UNEVALUABLE
      if (k === null || v === UNEVALUABLE) return UNEVALUABLE
      obj[k] = v
    }
    return obj
  }
  return UNEVALUABLE
}

function getExportedTarget(
  ts: typeof TS,
  stmt: TS.Statement,
): { target: TS.Expression; syntax: 'esm' | 'cjs' } | null {
  if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
    return { target: stmt.expression, syntax: 'esm' }
  }
  if (
    ts.isExpressionStatement(stmt) &&
    ts.isBinaryExpression(stmt.expression) &&
    stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isPropertyAccessExpression(stmt.expression.left) &&
    ts.isIdentifier(stmt.expression.left.expression) &&
    stmt.expression.left.expression.text === 'module' &&
    stmt.expression.left.name.text === 'exports'
  ) {
    return { target: stmt.expression.right, syntax: 'cjs' }
  }
  return null
}

function extractEntriesFromPureObject(
  ts: typeof TS,
  expr: TS.Expression,
  exportSyntax: 'esm' | 'cjs',
): StaticInspectionResult {
  const obj = unwrapTs(ts, expr)
  if (!ts.isObjectLiteralExpression(obj)) return EMPTY_INSPECTION
  let pluginsNode: TS.Expression | null = null
  for (const prop of obj.properties) {
    if (
      ts.isSpreadAssignment(prop) ||
      ts.isGetAccessorDeclaration(prop) ||
      ts.isSetAccessorDeclaration(prop) ||
      ts.isMethodDeclaration(prop) ||
      (prop.name && ts.isComputedPropertyName(prop.name))
    ) {
      return EMPTY_INSPECTION
    }
    if (
      ts.isPropertyAssignment(prop) &&
      staticName(ts, prop.name) === 'plugins'
    ) {
      pluginsNode = prop.initializer
    } else if (
      ts.isShorthandPropertyAssignment(prop) &&
      prop.name.text === 'plugins'
    ) {
      pluginsNode = null
    }
  }
  const arr = pluginsNode ? unwrapTs(ts, pluginsNode) : null
  if (!arr || !ts.isArrayLiteralExpression(arr)) return EMPTY_INSPECTION

  const out: StringPluginEntry[] = []
  let complete = true
  for (const rawEl of arr.elements) {
    if (ts.isSpreadElement(rawEl)) {
      complete = false
      continue
    }
    const el = unwrapTs(ts, rawEl)
    if (ts.isStringLiteral(el) || ts.isNoSubstitutionTemplateLiteral(el)) {
      out.push({ name: el.text, options: {} })
    } else if (
      ts.isArrayLiteralExpression(el) &&
      (el.elements.length === 1 || el.elements.length === 2)
    ) {
      const first = unwrapTs(ts, el.elements[0])
      if (
        !ts.isStringLiteral(first) &&
        !ts.isNoSubstitutionTemplateLiteral(first)
      ) {
        complete = false
        continue
      }
      if (el.elements.length === 1) {
        out.push({ name: first.text, options: {} })
      } else {
        const second = unwrapTs(ts, el.elements[1])
        if (ts.isIdentifier(second) && second.text === 'undefined') {
          out.push({ name: first.text, options: {} })
        } else {
          const opts = evalPureLiteral(ts, second)
          if (opts !== UNEVALUABLE) {
            out.push({ name: first.text, options: opts ?? {} })
          } else {
            out.push({ name: first.text, options: {} })
            complete = false
          }
        }
      }
    } else {
      complete = false
    }
  }
  const deduped = dedupeEntries(out)
  return {
    entries: deduped,
    complete: complete && deduped.length === out.length,
    exportSyntax,
  }
}

async function extractJsTsEntries(
  configPath: string,
  source: string,
): Promise<StaticInspectionResult> {
  const ts = await loadTypeScript()
  if (!ts) return EMPTY_INSPECTION
  const ext = extname(configPath)
  const sf = ts.createSourceFile(
    configPath,
    source,
    ts.ScriptTarget.Latest,
    false,
    ext === '.ts' || ext === '.mts' || ext === '.cts'
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JS,
  )
  const stmts = sf.statements.filter(
    (s) =>
      !ts.isImportDeclaration(s) &&
      !ts.isTypeAliasDeclaration(s) &&
      !ts.isInterfaceDeclaration(s) &&
      !ts.isEmptyStatement(s),
  )

  // Form A: single `export default <obj>` or `module.exports = <obj>`
  if (stmts.length === 1) {
    const exported = getExportedTarget(ts, stmts[0])
    return exported
      ? extractEntriesFromPureObject(ts, exported.target, exported.syntax)
      : EMPTY_INSPECTION
  }

  // Form B: `const id = <obj>; export default id;` (or `module.exports = id;`)
  if (stmts.length === 2) {
    const [declStmt, exportStmt] = stmts
    if (
      !ts.isVariableStatement(declStmt) ||
      (declStmt.declarationList.flags & ts.NodeFlags.Const) === 0 ||
      declStmt.declarationList.declarations.length !== 1
    ) {
      return EMPTY_INSPECTION
    }
    const decl = declStmt.declarationList.declarations[0]
    const exported = getExportedTarget(ts, exportStmt)
    const target = exported ? unwrapTs(ts, exported.target) : null
    if (
      ts.isIdentifier(decl.name) &&
      decl.initializer &&
      exported &&
      target &&
      ts.isIdentifier(target) &&
      target.text === decl.name.text
    ) {
      return extractEntriesFromPureObject(ts, decl.initializer, exported.syntax)
    }
  }
  return EMPTY_INSPECTION
}

async function inspectConfigStatically(
  configPath: string,
): Promise<StaticInspectionResult> {
  const fileName = basename(configPath)
  // Keep YAML files in `POSTCSS_CONFIG_FILES` solely for exact `postcss-load-config`
  // precedence shadowing; Next.js does not load YAML PostCSS configs, so let
  // Rsbuild's native `postcss-load-config` (`yaml`) handle them directly.
  if (YAML_EXTS.has(extname(configPath))) return EMPTY_INSPECTION

  let source: string
  try {
    source = readFileSync(configPath, 'utf8')
  } catch {
    return EMPTY_INSPECTION
  }

  if (JSON_FILES.has(fileName)) {
    try {
      const parsed = JSON.parse(source)
      const target = fileName === 'package.json' ? parsed?.postcss : parsed
      const plugins =
        target && typeof target === 'object'
          ? (target as { plugins?: unknown }).plugins
          : undefined
      const entries = extractStringPluginEntries(target)
      const complete =
        Array.isArray(plugins) &&
        plugins.every(
          (item) =>
            typeof item === 'string' ||
            (Array.isArray(item) &&
              (item.length === 1 || item.length === 2) &&
              typeof item[0] === 'string'),
        ) &&
        entries.length === plugins.length
      return { entries, complete }
    } catch {
      // Non-JSON `.postcssrc` (e.g. YAML) — let Rsbuild handle it natively.
      return EMPTY_INSPECTION
    }
  }
  return extractJsTsEntries(configPath, source)
}

/**
 * Purely static, read-only preflight check for common PostCSS configs using
 * Next.js's array-of-strings `plugins` shorthand (JSON and canonical
 * single-object JS/TS forms). Never imports or executes user JS/TS configs —
 * Rsbuild remains the sole executor.
 */
export async function checkPostcssConfig(
  searchRoot: string,
  options: CheckPostcssConfigOptions = {},
): Promise<void> {
  if (!searchRoot) return
  const configPath = findPostcssConfig(searchRoot, options.stopDir)
  if (!configPath) return

  const { entries, complete, exportSyntax } =
    await inspectConfigStatically(configPath)
  if (entries.length > 0) {
    const names = entries.map((p) => `'${p.name}'`).join(', ')
    const fixSection = complete
      ? 'Switch to object syntax (supported by both Next.js and Rsbuild):\n\n' +
        `${formatObjectSyntaxFix(configPath, entries, exportSyntax)}\n\n`
      : 'Convert `plugins` from an array to object syntax (preserving your existing plugin options, supported by both Next.js and Rsbuild).\n\n'
    throw new Error(
      `Unsupported PostCSS config syntax in ${configPath}.\n` +
        `Next.js's array-of-strings \`plugins\` shorthand (${names}) ` +
        'is not supported by Rsbuild / postcss-load-config.\n\n' +
        fixSection +
        `See ${POSTCSS_DOCS_URL}`,
    )
  }
}
