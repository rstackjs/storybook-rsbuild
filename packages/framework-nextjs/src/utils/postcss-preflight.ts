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
  if (YAML_EXTS.has(ext)) {
    return `plugins:\n${entries.map((e) => `  '${e.name}': ${fmtVal(e.options, '  ')}`).join('\n')}`
  }
  const body = entries
    .map((e) => `    '${e.name}': ${fmtVal(e.options, '    ')},`)
    .join('\n')
  const head = CJS_EXTS.has(ext) ? 'module.exports = {' : 'export default {'
  return `${head}\n  plugins: {\n${body}\n  },\n}`
}

let cachedTs: typeof TS | null | undefined
async function loadTypeScript(): Promise<typeof TS | null> {
  if (cachedTs === undefined) {
    try {
      const mod = await import('typescript')
      cachedTs = mod.default ?? mod
    } catch {
      cachedTs = null
    }
  }
  return cachedTs
}

// --- Pure static JS/TS AST helpers (strictly sound Forms A & B only) ---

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

function getExportedTarget(ts: typeof TS, stmt: TS.Statement) {
  if (ts.isExportAssignment(stmt) && !stmt.isExportEquals)
    return stmt.expression
  if (
    ts.isExpressionStatement(stmt) &&
    ts.isBinaryExpression(stmt.expression) &&
    stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
    ts.isPropertyAccessExpression(stmt.expression.left) &&
    ts.isIdentifier(stmt.expression.left.expression) &&
    stmt.expression.left.expression.text === 'module' &&
    stmt.expression.left.name.text === 'exports'
  ) {
    return stmt.expression.right
  }
  return null
}

function extractEntriesFromPureObject(ts: typeof TS, expr: TS.Expression) {
  const obj = unwrapTs(ts, expr)
  if (!ts.isObjectLiteralExpression(obj)) return []
  let pluginsNode: TS.Expression | null = null
  for (const prop of obj.properties) {
    if (
      ts.isSpreadAssignment(prop) ||
      ts.isGetAccessorDeclaration(prop) ||
      ts.isSetAccessorDeclaration(prop) ||
      ts.isMethodDeclaration(prop) ||
      (prop.name && ts.isComputedPropertyName(prop.name))
    ) {
      return []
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
  if (!arr || !ts.isArrayLiteralExpression(arr)) return []

  const out: StringPluginEntry[] = []
  for (const rawEl of arr.elements) {
    if (ts.isSpreadElement(rawEl)) return []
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
        continue
      }
      if (el.elements.length === 1) {
        out.push({ name: first.text, options: {} })
      } else {
        const second = unwrapTs(ts, el.elements[1])
        const opts = ts.isObjectLiteralExpression(second)
          ? evalPureLiteral(ts, second)
          : UNEVALUABLE
        if (opts !== UNEVALUABLE) out.push({ name: first.text, options: opts })
      }
    }
  }
  return dedupeEntries(out)
}

async function extractJsTsEntries(configPath: string, source: string) {
  const ts = await loadTypeScript()
  if (!ts) return []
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
    return exported ? extractEntriesFromPureObject(ts, exported) : []
  }

  // Form B: `const id = <obj>; export default id;` (or `module.exports = id;`)
  if (stmts.length === 2) {
    const [declStmt, exportStmt] = stmts
    if (
      !ts.isVariableStatement(declStmt) ||
      (declStmt.declarationList.flags & ts.NodeFlags.Const) === 0 ||
      declStmt.declarationList.declarations.length !== 1
    ) {
      return []
    }
    const decl = declStmt.declarationList.declarations[0]
    const exported = getExportedTarget(ts, exportStmt)
    const target = exported ? unwrapTs(ts, exported) : null
    if (
      ts.isIdentifier(decl.name) &&
      decl.initializer &&
      target &&
      ts.isIdentifier(target) &&
      target.text === decl.name.text
    ) {
      return extractEntriesFromPureObject(ts, decl.initializer)
    }
  }
  return []
}

// --- Sound static YAML scanner (column-0 top-level `plugins:` only) ---

function splitTopLevelCommas(raw: string): string[] | null {
  const out: string[] = []
  let start = 0
  let depth = 0
  let quote = ''
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (quote) {
      if (quote === '"' && ch === '\\') i++
      else if (ch === quote) quote = ''
    } else if (ch === "'" || ch === '"') quote = ch
    else if (ch === '[' || ch === '{') depth++
    else if (ch === ']' || ch === '}') {
      if (--depth < 0) return null
    } else if (ch === ',' && depth === 0) {
      out.push(raw.slice(start, i).trim())
      start = i + 1
    }
  }
  if (quote || depth !== 0) return null
  const tail = raw.slice(start).trim()
  if (tail) out.push(tail)
  return out
}

function unquoteYamlName(raw: string): string | null {
  const s = raw.trim()
  if (!s || s.startsWith('{') || s.startsWith('[')) return null
  const q = /^(?:'([^']*)'|"([^"]*)")$/.exec(s)
  return q ? (q[1] ?? q[2] ?? null) : /[:&*]/.test(s) ? null : s
}

function parseYamlOptions(raw: string, ts: typeof TS | null): unknown {
  try {
    return JSON.parse(raw)
  } catch {
    if (!ts) return {}
    const sf = ts.createSourceFile('_.js', `(${raw})`, ts.ScriptTarget.Latest)
    const stmt = sf.statements[0]
    if (stmt && ts.isExpressionStatement(stmt)) {
      const val = evalPureLiteral(ts, stmt.expression)
      if (val !== UNEVALUABLE && val !== undefined) return val
    }
    return {}
  }
}

function parseYamlItem(
  raw: string,
  ts: typeof TS | null,
): StringPluginEntry | null {
  const s = raw.replace(/\s+#[^'"]*$/, '').trim()
  if (!s) return null
  if (s.startsWith('[') && s.endsWith(']')) {
    const items = splitTopLevelCommas(s.slice(1, -1))
    const name = items?.length ? unquoteYamlName(items[0]) : null
    if (!name || items!.length > 2) return null
    return {
      name,
      options: items!.length === 2 ? parseYamlOptions(items![1], ts) : {},
    }
  }
  const name = unquoteYamlName(s)
  return name ? { name, options: {} } : null
}

async function extractYamlEntries(
  source: string,
): Promise<StringPluginEntry[]> {
  const lines = source.split(/\r?\n/)
  if (
    lines.some(
      (l) =>
        /^---\s*(?:#.*)?$/.test(l) ||
        /^\s*<<\s*:/.test(l) ||
        /(?:^|\s)[&*]\w/.test(l.replace(/\s+#[^'"]*$/, '')),
    )
  ) {
    return []
  }

  const ts = await loadTypeScript()
  const TOP_PLUGINS_RE = /^(?:plugins|'plugins'|"plugins")\s*:/
  let lastTop: StringPluginEntry[] | null = null

  for (let i = 0; i < lines.length; i++) {
    if (/^\s/.test(lines[i])) continue // Strictly column 0 — ignore nested keys
    const line = lines[i].replace(/\s+#[^'"]*$/, '').trim()
    if (!TOP_PLUGINS_RE.test(line)) continue

    const rest = line.replace(TOP_PLUGINS_RE, '').trim()
    if (rest) {
      const items =
        rest.startsWith('[') && rest.endsWith(']')
          ? splitTopLevelCommas(rest.slice(1, -1))
          : null
      const parsed = items?.map((item) => parseYamlItem(item, ts))
      lastTop =
        parsed?.length &&
        parsed.every((e): e is StringPluginEntry => e !== null)
          ? dedupeEntries(parsed)
          : null
      continue
    }

    const entries: StringPluginEntry[] = []
    let valid = true
    let j = i + 1
    for (; j < lines.length; j++) {
      if (/^\s*(?:#.*)?$/.test(lines[j])) continue
      if (!/^\s/.test(lines[j])) break
      const seq = /^\s+-\s+(.+)$/.exec(lines[j])
      const entry = seq ? parseYamlItem(seq[1], ts) : null
      if (!entry) {
        valid = false
        break
      }
      entries.push(entry)
    }
    i = j - 1
    lastTop = valid && entries.length > 0 ? dedupeEntries(entries) : null
  }
  return lastTop ?? []
}

async function inspectConfigStatically(configPath: string) {
  let source: string
  try {
    source = readFileSync(configPath, 'utf8')
  } catch {
    return []
  }
  const fileName = basename(configPath)
  if (YAML_EXTS.has(extname(configPath))) return extractYamlEntries(source)
  if (JSON_FILES.has(fileName)) {
    try {
      const parsed = JSON.parse(source)
      return extractStringPluginEntries(
        fileName === 'package.json' ? parsed?.postcss : parsed,
      )
    } catch {
      return fileName === '.postcssrc' ? extractYamlEntries(source) : []
    }
  }
  return extractJsTsEntries(configPath, source)
}

/**
 * Purely static, mathematically sound, read-only preflight check for PostCSS
 * configs using Next.js's array-of-strings `plugins` shorthand. Never imports
 * or executes user JS/TS configs — Rsbuild remains the sole executor.
 */
export async function checkPostcssConfig(
  searchRoot: string,
  options: CheckPostcssConfigOptions = {},
): Promise<void> {
  if (!searchRoot) return
  const configPath = findPostcssConfig(searchRoot, options.stopDir)
  if (!configPath) return

  const stringPlugins = await inspectConfigStatically(configPath)
  if (stringPlugins.length > 0) {
    const fixSnippet = formatObjectSyntaxFix(configPath, stringPlugins)
    throw new Error(
      `Unsupported PostCSS config syntax in ${configPath}.\n` +
        `Next.js's array-of-strings \`plugins\` shorthand (${stringPlugins.map((p) => `'${p.name}'`).join(', ')}) ` +
        'is not supported by Rsbuild / postcss-load-config.\n\n' +
        'Switch to object syntax (supported by both Next.js and Rsbuild):\n\n' +
        `${fixSnippet}\n\n` +
        `See ${POSTCSS_DOCS_URL}`,
    )
  }
}
