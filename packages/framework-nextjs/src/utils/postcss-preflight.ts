import { readFileSync, statSync } from 'node:fs'
import { basename, dirname, extname, join, resolve } from 'node:path'
import type * as TS from 'typescript'

const POSTCSS_DOCS_URL =
  'https://storybook.rsbuild.rs/guide/framework/nextjs#postcss--tailwind-css'

/**
 * Search order matching Rsbuild's bundled `postcss-load-config@6` (`lilconfig`):
 * JSON -> YAML -> TS -> JS.
 */
const POSTCSS_CONFIG_FILES = [
  'package.json',
  '.postcssrc',
  '.postcssrc.json',
  '.postcssrc.yaml',
  '.postcssrc.yml',
  '.postcssrc.ts',
  '.postcssrc.cts',
  '.postcssrc.mts',
  '.postcssrc.js',
  '.postcssrc.cjs',
  '.postcssrc.mjs',
  'postcss.config.ts',
  'postcss.config.cts',
  'postcss.config.mts',
  'postcss.config.js',
  'postcss.config.cjs',
  'postcss.config.mjs',
] as const

const JSON_CONFIG_FILES = new Set([
  'package.json',
  '.postcssrc',
  '.postcssrc.json',
])
const YAML_EXTENSIONS = new Set(['.yaml', '.yml'])
const CJS_EXTENSIONS = new Set(['.cjs', '.cts'])

export interface StringPluginEntry {
  name: string
  options: unknown
}

function isFileSync(filePath: string): boolean {
  try {
    return statSync(filePath).isFile()
  } catch {
    return false
  }
}

/**
 * Mirrors `@rsbuild/core` >= 2.3's `findWorkspaceRoot(root)` so PostCSS
 * preflight stops at the workspace root boundary (note: `@rsbuild/core` 2.2.x
 * did not pass `stopDir` to `postcss-load-config`, falling back to `lilconfig`'s
 * `os.homedir()` stop boundary; stopping at workspace root prevents scanning
 * unrelated ancestor configs outside the workspace).
 */
export function findWorkspaceRoot(root: string): string {
  const start = resolve(root)
  let packageRoot: string | undefined
  let current = start

  while (true) {
    if (
      isFileSync(join(current, 'pnpm-workspace.yaml')) ||
      isFileSync(join(current, 'lerna.json'))
    ) {
      return current
    }

    const packageJson = join(current, 'package.json')
    if (isFileSync(packageJson)) {
      packageRoot ??= current
      try {
        const pkg = JSON.parse(readFileSync(packageJson, 'utf8'))
        if (pkg?.workspaces) return current
      } catch {
        // Ignore malformed package.json while probing workspace root
      }
    }

    const parent = dirname(current)
    if (parent === current) return packageRoot ?? start
    current = parent
  }
}

function dedupePluginEntries(
  entries: StringPluginEntry[],
): StringPluginEntry[] {
  const seen = new Set<string>()
  const unique: StringPluginEntry[] = []
  for (const entry of entries) {
    if (!seen.has(entry.name)) {
      seen.add(entry.name)
      unique.push(entry)
    }
  }
  return unique
}

/**
 * Extract Next.js array-of-strings plugin entries (`['@tailwindcss/postcss']`
 * or `[['postcss-preset-env', { stage: 3 }]]`) from a parsed PostCSS config
 * object, preserving tuple plugin options. Plugin functions/objects are ignored.
 */
export function extractStringPluginEntries(
  config: unknown,
): StringPluginEntry[] {
  if (!config || typeof config !== 'object') return []
  const plugins = (config as { plugins?: unknown }).plugins
  if (!Array.isArray(plugins)) return []

  return dedupePluginEntries(
    plugins.flatMap((entry): StringPluginEntry[] => {
      if (typeof entry === 'string') {
        return [{ name: entry, options: {} }]
      }
      if (Array.isArray(entry) && typeof entry[0] === 'string') {
        return [
          {
            name: entry[0],
            options: entry.length > 1 && entry[1] !== undefined ? entry[1] : {},
          },
        ]
      }
      return []
    }),
  )
}

/**
 * Locate the nearest PostCSS configuration file walking upward from `startDir`,
 * stopping at `stopDir` (defaulting to `findWorkspaceRoot(startDir)` to match
 * Rsbuild >= 2.3's `loadUserPostcssrc`). Purely read-only.
 */
export function findPostcssConfig(
  startDir: string,
  stopDir: string = findWorkspaceRoot(startDir),
): string | null {
  let current = resolve(startDir)
  const resolvedStop = resolve(stopDir)

  while (true) {
    for (const filename of POSTCSS_CONFIG_FILES) {
      const candidate = join(current, filename)
      if (!isFileSync(candidate)) continue

      if (filename === 'package.json') {
        try {
          const pkg = JSON.parse(readFileSync(candidate, 'utf8'))
          if (pkg && typeof pkg === 'object' && pkg.postcss) {
            return candidate
          }
        } catch {
          // Ignore malformed package.json while probing
        }
        continue
      }

      // Match `lilconfig`'s `ignoreEmptySearchPlaces: true` default: skip empty
      // or whitespace-only PostCSS config files and continue searching.
      try {
        if (readFileSync(candidate, 'utf8').trim() === '') {
          continue
        }
      } catch {
        continue
      }

      return candidate
    }

    if (current === resolvedStop) return null
    const parent = dirname(current)
    if (parent === current) return null
    current = parent
  }
}

function formatOptionValue(options: unknown, indent: string): string {
  const serialized = JSON.stringify(options, null, 2)
  if (serialized === undefined) return '{}'
  return serialized.replaceAll('\n', `\n${indent}`)
}

function formatObjectSyntaxFix(
  configPath: string,
  entries: StringPluginEntry[],
): string {
  const fileName = basename(configPath)
  const ext = extname(configPath)

  if (fileName === 'package.json') {
    const jsonEntries = entries
      .map(
        ({ name, options }) =>
          `      ${JSON.stringify(name)}: ${formatOptionValue(options, '      ')}`,
      )
      .join(',\n')
    return `{\n  "postcss": {\n    "plugins": {\n${jsonEntries}\n    }\n  }\n}`
  }

  if (JSON_CONFIG_FILES.has(fileName)) {
    const jsonEntries = entries
      .map(
        ({ name, options }) =>
          `    ${JSON.stringify(name)}: ${formatOptionValue(options, '    ')}`,
      )
      .join(',\n')
    return `{\n  "plugins": {\n${jsonEntries}\n  }\n}`
  }

  if (YAML_EXTENSIONS.has(ext)) {
    const yamlEntries = entries
      .map(
        ({ name, options }) =>
          `  '${name}': ${formatOptionValue(options, '  ')}`,
      )
      .join('\n')
    return `plugins:\n${yamlEntries}`
  }

  const jsEntries = entries
    .map(
      ({ name, options }) =>
        `    '${name}': ${formatOptionValue(options, '    ')},`,
    )
    .join('\n')
  const exportPrefix = CJS_EXTENSIONS.has(ext)
    ? 'module.exports = {'
    : 'export default {'
  return `${exportPrefix}\n  plugins: {\n${jsEntries}\n  },\n}`
}

// --- Pure static YAML flow/block sequence scanner ---

function stripYamlTrailingComment(raw: string): string {
  let quote: "'" | '"' | null = null
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (quote) {
      if (quote === '"' && ch === '\\') {
        i++
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
    } else if (ch === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i).trim()
    }
  }
  return raw.trim()
}

function splitYamlFlowItems(inner: string): string[] | null {
  const items: string[] = []
  let start = 0
  let depth = 0
  let quote: "'" | '"' | null = null

  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (quote) {
      if (quote === '"' && ch === '\\') {
        i++
      } else if (ch === quote) {
        quote = null
      }
      continue
    }
    if (ch === "'" || ch === '"') {
      quote = ch
    } else if (ch === '[' || ch === '{') {
      depth++
    } else if (ch === ']' || ch === '}') {
      depth--
      if (depth < 0) return null
    } else if (ch === ',' && depth === 0) {
      items.push(inner.slice(start, i).trim())
      start = i + 1
    }
  }
  if (quote || depth !== 0) return null
  const tail = inner.slice(start).trim()
  if (tail) items.push(tail)
  return items
}

function stripYamlScalarName(raw: string): string | null {
  const trimmed = stripYamlTrailingComment(raw)
  if (!trimmed || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return null
  }
  const quoted = /^(?:'([^']*)'|"([^"]*)")$/.exec(trimmed)
  if (quoted) {
    return quoted[1] ?? quoted[2] ?? null
  }
  if (trimmed.includes(':')) {
    return null
  }
  return trimmed
}

function parseYamlFlowValue(raw: string, depth = 0): unknown {
  if (depth > 8) return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined

  const quoted = /^(?:'([^']*)'|"([^"]*)")$/.exec(trimmed)
  if (quoted) return quoted[1] ?? quoted[2] ?? ''
  if (trimmed === 'true') return true
  if (trimmed === 'false') return false
  if (trimmed === 'null' || trimmed === '~') return null
  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) return Number(trimmed)

  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const parts = splitYamlFlowItems(trimmed.slice(1, -1))
    if (!parts) return undefined
    return parts.map((p) => parseYamlFlowValue(p, depth + 1))
  }

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    const parts = splitYamlFlowItems(trimmed.slice(1, -1))
    if (!parts) return undefined
    const obj: Record<string, unknown> = {}
    for (const part of parts) {
      const colonIdx = findTopLevelColon(part)
      if (colonIdx === -1) return undefined
      const key = stripYamlScalarName(part.slice(0, colonIdx))
      if (!key) return undefined
      obj[key] = parseYamlFlowValue(part.slice(colonIdx + 1), depth + 1)
    }
    return obj
  }

  return trimmed
}

function findTopLevelColon(raw: string): number {
  let quote: "'" | '"' | null = null
  let depth = 0
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (quote) {
      if (quote === '"' && ch === '\\') i++
      else if (ch === quote) quote = null
      continue
    }
    if (ch === "'" || ch === '"') quote = ch
    else if (ch === '[' || ch === '{') depth++
    else if (ch === ']' || ch === '}') depth--
    else if (ch === ':' && depth === 0) return i
  }
  return -1
}

function parseYamlPluginSequenceItem(raw: string): StringPluginEntry | null {
  const trimmed = stripYamlTrailingComment(raw)
  if (!trimmed) return null

  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    const parts = splitYamlFlowItems(trimmed.slice(1, -1))
    if (!parts || parts.length === 0) return null
    const name = stripYamlScalarName(parts[0])
    if (!name) return null
    const options = parts.length > 1 ? (parseYamlFlowValue(parts[1]) ?? {}) : {}
    return { name, options }
  }

  const name = stripYamlScalarName(trimmed)
  return name ? { name, options: {} } : null
}

/**
 * Pure read-only static check for array-of-strings (or tuple-array) `plugins`
 * shorthand in `.postcssrc.yaml` / `.postcssrc.yml` (never false-positives on
 * valid YAML object syntax).
 */
function extractYamlStringPluginEntries(source: string): StringPluginEntry[] {
  const lines = source.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const inlineMatch = /^plugins\s*:\s*(\[.+\])\s*$/.exec(
      stripYamlTrailingComment(line),
    )
    if (inlineMatch) {
      const items = splitYamlFlowItems(inlineMatch[1].slice(1, -1))
      if (!items || items.length === 0) return []
      const parsed = items.map(parseYamlPluginSequenceItem)
      if (parsed.every((e): e is StringPluginEntry => e !== null)) {
        return dedupePluginEntries(parsed)
      }
      return []
    }

    if (/^plugins\s*:\s*(?:#.*)?$/.test(line)) {
      const entries: StringPluginEntry[] = []
      for (let j = i + 1; j < lines.length; j++) {
        const nextLine = lines[j]
        if (/^\s*(?:#.*)?$/.test(nextLine)) continue
        if (!/^\s+/.test(nextLine)) break
        const seqMatch = /^\s+-\s+(.+)$/.exec(nextLine)
        if (!seqMatch) {
          // Mapping entry under `plugins:` (object syntax) -> valid config.
          return []
        }
        const entry = parseYamlPluginSequenceItem(seqMatch[1])
        if (!entry) return []
        entries.push(entry)
      }
      return dedupePluginEntries(entries)
    }
  }
  return []
}

// --- Pure static, strictly sound JS/TS AST inspector ---

type ConstBindings = Map<string, TS.Expression>

const MAX_AST_EVAL_DEPTH = 12

function unwrapExpression(ts: typeof TS, expr: TS.Expression): TS.Expression {
  let current = expr
  while (true) {
    if (
      ts.isParenthesizedExpression(current) ||
      ts.isAsExpression(current) ||
      ts.isSatisfiesExpression(current) ||
      ts.isTypeAssertionExpression(current) ||
      ts.isNonNullExpression(current)
    ) {
      current = current.expression
    } else {
      return current
    }
  }
}

function getStaticPropertyName(
  ts: typeof TS,
  name: TS.PropertyName,
): string | null {
  if (
    ts.isIdentifier(name) ||
    ts.isStringLiteral(name) ||
    ts.isNoSubstitutionTemplateLiteral(name)
  ) {
    return name.text
  }
  if (ts.isComputedPropertyName(name)) {
    const inner = unwrapExpression(ts, name.expression)
    if (
      ts.isStringLiteral(inner) ||
      ts.isNoSubstitutionTemplateLiteral(inner)
    ) {
      return inner.text
    }
  }
  return null
}

/**
 * Conservatively marks any identifier that is mutated or passed to a function
 * (e.g. `cfg.plugins = {}`, `Object.assign(cfg, ...)`, `plugins.pop()`) so we
 * never resolve a `const` binding whose object/array value may have changed.
 */
function collectPotentiallyMutatedIdentifiers(
  ts: typeof TS,
  sf: TS.SourceFile,
): Set<string> {
  const mutated = new Set<string>()
  const visit = (node: TS.Node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment
    ) {
      const root = getRootIdentifier(ts, node.left)
      if (root) mutated.add(root)
    } else if (ts.isDeleteExpression(node)) {
      const root = getRootIdentifier(ts, node.expression)
      if (root) mutated.add(root)
    } else if (ts.isCallExpression(node)) {
      if (
        ts.isPropertyAccessExpression(node.expression) ||
        ts.isElementAccessExpression(node.expression)
      ) {
        const root = getRootIdentifier(ts, node.expression.expression)
        if (root) mutated.add(root)
      }
      for (const arg of node.arguments) {
        const root = getRootIdentifier(ts, arg)
        if (root) mutated.add(root)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sf)
  return mutated
}

function getRootIdentifier(ts: typeof TS, expr: TS.Expression): string | null {
  let current = unwrapExpression(ts, expr)
  while (
    ts.isPropertyAccessExpression(current) ||
    ts.isElementAccessExpression(current)
  ) {
    current = unwrapExpression(ts, current.expression)
  }
  return ts.isIdentifier(current) ? current.text : null
}

/**
 * Collects ONLY unmutated `const` bindings in `statements`. Mutable `let`/`var`
 * declarations delete any shadowed outer binding so we never resolve mutable
 * or shadowed identifiers.
 */
function collectConstBindings(
  ts: typeof TS,
  statements: readonly TS.Statement[],
  mutated: Set<string>,
  parentBindings?: ConstBindings,
): ConstBindings {
  const bindings: ConstBindings = new Map(parentBindings)
  for (const stmt of statements) {
    if (!ts.isVariableStatement(stmt)) continue
    const isConst = (stmt.declarationList.flags & ts.NodeFlags.Const) !== 0
    for (const decl of stmt.declarationList.declarations) {
      if (!ts.isIdentifier(decl.name)) continue
      const name = decl.name.text
      if (isConst && decl.initializer && !mutated.has(name)) {
        bindings.set(name, decl.initializer)
      } else {
        bindings.delete(name)
      }
    }
  }
  return bindings
}

function evalStaticLiteral(
  ts: typeof TS,
  expr: TS.Expression,
  bindings: ConstBindings,
  seen: Set<string>,
  depth: number,
): { ok: true; value: unknown } | { ok: false } {
  if (depth > MAX_AST_EVAL_DEPTH) return { ok: false }
  const node = unwrapExpression(ts, expr)

  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return { ok: true, value: node.text }
  }
  if (ts.isNumericLiteral(node)) {
    return { ok: true, value: Number(node.text) }
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) return { ok: true, value: true }
  if (node.kind === ts.SyntaxKind.FalseKeyword)
    return { ok: true, value: false }
  if (node.kind === ts.SyntaxKind.NullKeyword) return { ok: true, value: null }

  if (ts.isPrefixUnaryExpression(node)) {
    const inner = evalStaticLiteral(ts, node.operand, bindings, seen, depth + 1)
    if (inner.ok && typeof inner.value === 'number') {
      if (node.operator === ts.SyntaxKind.MinusToken) {
        return { ok: true, value: -inner.value }
      }
      if (node.operator === ts.SyntaxKind.PlusToken) {
        return { ok: true, value: +inner.value }
      }
    }
    return { ok: false }
  }

  if (ts.isIdentifier(node)) {
    if (node.text === 'undefined') return { ok: true, value: undefined }
    if (seen.has(node.text)) return { ok: false }
    const target = bindings.get(node.text)
    if (!target) return { ok: false }
    const nextSeen = new Set(seen)
    nextSeen.add(node.text)
    return evalStaticLiteral(ts, target, bindings, nextSeen, depth + 1)
  }

  if (ts.isArrayLiteralExpression(node)) {
    const arr: unknown[] = []
    for (const el of node.elements) {
      if (ts.isSpreadElement(el)) {
        const spreadVal = evalStaticLiteral(
          ts,
          el.expression,
          bindings,
          seen,
          depth + 1,
        )
        if (!spreadVal.ok || !Array.isArray(spreadVal.value)) {
          return { ok: false }
        }
        arr.push(...spreadVal.value)
      } else {
        const elVal = evalStaticLiteral(ts, el, bindings, seen, depth + 1)
        if (!elVal.ok) return { ok: false }
        arr.push(elVal.value)
      }
    }
    return { ok: true, value: arr }
  }

  if (ts.isObjectLiteralExpression(node)) {
    const obj: Record<string, unknown> = {}
    for (const prop of node.properties) {
      if (ts.isPropertyAssignment(prop)) {
        const key = getStaticPropertyName(ts, prop.name)
        if (key === null) return { ok: false }
        const val = evalStaticLiteral(
          ts,
          prop.initializer,
          bindings,
          seen,
          depth + 1,
        )
        if (!val.ok) return { ok: false }
        obj[key] = val.value
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const val = evalStaticLiteral(ts, prop.name, bindings, seen, depth + 1)
        if (!val.ok) return { ok: false }
        obj[prop.name.text] = val.value
      } else {
        return { ok: false }
      }
    }
    return { ok: true, value: obj }
  }

  return { ok: false }
}

function extractEntriesFromArrayNode(
  ts: typeof TS,
  arrayNode: TS.ArrayLiteralExpression,
  bindings: ConstBindings,
  seen: Set<string>,
  depth: number,
): StringPluginEntry[] {
  if (depth > MAX_AST_EVAL_DEPTH) return []
  const entries: StringPluginEntry[] = []

  for (const rawEl of arrayNode.elements) {
    if (ts.isSpreadElement(rawEl)) {
      entries.push(
        ...extractEntriesFromPluginsExpr(
          ts,
          rawEl.expression,
          bindings,
          seen,
          depth + 1,
        ),
      )
      continue
    }

    const el = unwrapExpression(ts, rawEl)
    if (ts.isStringLiteral(el) || ts.isNoSubstitutionTemplateLiteral(el)) {
      entries.push({ name: el.text, options: {} })
      continue
    }

    if (ts.isArrayLiteralExpression(el) && el.elements.length > 0) {
      const first = unwrapExpression(ts, el.elements[0])
      if (
        ts.isStringLiteral(first) ||
        ts.isNoSubstitutionTemplateLiteral(first)
      ) {
        let options: unknown = {}
        if (el.elements.length > 1) {
          const evaluated = evalStaticLiteral(
            ts,
            el.elements[1],
            bindings,
            seen,
            depth + 1,
          )
          if (evaluated.ok && evaluated.value !== undefined) {
            options = evaluated.value
          }
        }
        entries.push({ name: first.text, options })
      }
    }
  }

  return dedupePluginEntries(entries)
}

/**
 * Strictly sound extraction from a `plugins` property expression:
 * - Accepts direct `ArrayLiteralExpression`, immutable `const` identifier
 *   references, and `ConditionalExpression` only when BOTH branches statically
 *   produce string-plugin arrays.
 * - Never evaluates call expressions (e.g. `.filter(...)`) or dynamic code.
 */
function extractEntriesFromPluginsExpr(
  ts: typeof TS,
  expr: TS.Expression,
  bindings: ConstBindings,
  seen: Set<string>,
  depth: number,
): StringPluginEntry[] {
  if (depth > MAX_AST_EVAL_DEPTH) return []
  const node = unwrapExpression(ts, expr)

  if (ts.isArrayLiteralExpression(node)) {
    return extractEntriesFromArrayNode(ts, node, bindings, seen, depth + 1)
  }

  if (ts.isIdentifier(node)) {
    if (seen.has(node.text)) return []
    const target = bindings.get(node.text)
    if (!target) return []
    const nextSeen = new Set(seen)
    nextSeen.add(node.text)
    return extractEntriesFromPluginsExpr(
      ts,
      target,
      bindings,
      nextSeen,
      depth + 1,
    )
  }

  if (ts.isConditionalExpression(node)) {
    const trueEntries = extractEntriesFromPluginsExpr(
      ts,
      node.whenTrue,
      bindings,
      seen,
      depth + 1,
    )
    const falseEntries = extractEntriesFromPluginsExpr(
      ts,
      node.whenFalse,
      bindings,
      seen,
      depth + 1,
    )
    if (trueEntries.length > 0 && falseEntries.length > 0) {
      return dedupePluginEntries([...trueEntries, ...falseEntries])
    }
  }

  return []
}

function collectReturnExpressions(
  ts: typeof TS,
  block: TS.Block,
): TS.Expression[] {
  const returns: TS.Expression[] = []
  const visit = (node: TS.Node) => {
    // Do not descend into nested functions (e.g. plugin factory callbacks).
    if (node !== block && (ts.isFunctionLike(node) || ts.isClassLike(node))) {
      return
    }
    if (ts.isReturnStatement(node)) {
      if (node.expression) returns.push(node.expression)
      return
    }
    ts.forEachChild(node, visit)
  }
  visit(block)
  return returns
}

function extractEntriesFromBlock(
  ts: typeof TS,
  block: TS.Block,
  mutated: Set<string>,
  parentBindings: ConstBindings,
  seen: Set<string>,
  depth: number,
): StringPluginEntry[] {
  // Require an unconditional trailing return so an implicit `undefined`
  // fallthrough path can never trigger a false positive.
  const lastStmt = block.statements[block.statements.length - 1]
  if (!lastStmt || !ts.isReturnStatement(lastStmt) || !lastStmt.expression) {
    return []
  }

  const localBindings = collectConstBindings(
    ts,
    block.statements,
    mutated,
    parentBindings,
  )
  const returnExprs = collectReturnExpressions(ts, block)
  if (returnExprs.length === 0) return []
  const allResults = returnExprs.map((ret) =>
    extractEntriesFromConfigExpr(
      ts,
      ret,
      mutated,
      localBindings,
      seen,
      depth + 1,
    ),
  )
  return allResults.every((r) => r.length > 0)
    ? dedupePluginEntries(allResults.flat())
    : []
}

/**
 * Finds the effective `plugins` expression in an `ObjectLiteralExpression`.
 * Takes the LAST `plugins` property, and bails out (`null`) if any later
 * `SpreadAssignment`, dynamic computed property key, or accessor/method named
 * `plugins` could override it at runtime.
 */
function findEffectivePluginsExpr(
  ts: typeof TS,
  obj: TS.ObjectLiteralExpression,
): TS.Expression | null {
  let pluginsExpr: TS.Expression | null = null
  for (const prop of obj.properties) {
    if (ts.isSpreadAssignment(prop)) {
      pluginsExpr = null
      continue
    }
    if (ts.isPropertyAssignment(prop)) {
      const key = getStaticPropertyName(ts, prop.name)
      if (key === 'plugins') {
        pluginsExpr = prop.initializer
      } else if (key === null) {
        // Dynamic computed property key may evaluate to `'plugins'`.
        pluginsExpr = null
      }
      continue
    }
    if (ts.isShorthandPropertyAssignment(prop)) {
      if (prop.name.text === 'plugins') {
        pluginsExpr = prop.name
      }
      continue
    }
    if (
      (ts.isMethodDeclaration(prop) ||
        ts.isGetAccessorDeclaration(prop) ||
        ts.isSetAccessorDeclaration(prop)) &&
      getStaticPropertyName(ts, prop.name) === 'plugins'
    ) {
      pluginsExpr = null
    }
  }
  return pluginsExpr
}

function extractEntriesFromConfigExpr(
  ts: typeof TS,
  expr: TS.Expression,
  mutated: Set<string>,
  bindings: ConstBindings,
  seen: Set<string>,
  depth: number,
): StringPluginEntry[] {
  if (depth > MAX_AST_EVAL_DEPTH) return []
  const node = unwrapExpression(ts, expr)

  if (ts.isIdentifier(node)) {
    if (seen.has(node.text)) return []
    const target = bindings.get(node.text)
    if (!target) return []
    const nextSeen = new Set(seen)
    nextSeen.add(node.text)
    return extractEntriesFromConfigExpr(
      ts,
      target,
      mutated,
      bindings,
      nextSeen,
      depth + 1,
    )
  }

  if (ts.isObjectLiteralExpression(node)) {
    const pluginsExpr = findEffectivePluginsExpr(ts, node)
    if (!pluginsExpr) return []
    return extractEntriesFromPluginsExpr(
      ts,
      pluginsExpr,
      bindings,
      seen,
      depth + 1,
    )
  }

  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    if (!ts.isBlock(node.body)) {
      return extractEntriesFromConfigExpr(
        ts,
        node.body,
        mutated,
        bindings,
        seen,
        depth + 1,
      )
    }
    return extractEntriesFromBlock(
      ts,
      node.body,
      mutated,
      bindings,
      seen,
      depth,
    )
  }

  return []
}

let cachedTs: typeof TS | null | undefined

async function loadTypeScript(): Promise<typeof TS | null> {
  if (cachedTs !== undefined) return cachedTs
  try {
    const mod = await import('typescript')
    cachedTs = mod.default ?? mod
  } catch {
    cachedTs = null
  }
  return cachedTs
}

/**
 * Pure static, strictly sound AST inspection of JS/TS PostCSS configs via
 * TypeScript's parser. NEVER imports or executes user code, guaranteeing zero
 * side effects, zero double-execution, and zero false positives on valid
 * Rsbuild configs.
 */
async function extractJsTsStringPluginEntries(
  configPath: string,
  source: string,
): Promise<StringPluginEntry[]> {
  const ts = await loadTypeScript()
  if (!ts) return []

  const ext = extname(configPath)
  const scriptKind =
    ext === '.ts' || ext === '.mts' || ext === '.cts'
      ? ts.ScriptKind.TS
      : ts.ScriptKind.JS

  const sf = ts.createSourceFile(
    configPath,
    source,
    ts.ScriptTarget.Latest,
    false,
    scriptKind,
  )

  const mutated = collectPotentiallyMutatedIdentifiers(ts, sf)
  const bindings = collectConstBindings(ts, sf.statements, mutated)
  const functionDecls = new Map<string, TS.FunctionDeclaration>()
  for (const stmt of sf.statements) {
    if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      functionDecls.set(stmt.name.text, stmt)
    }
  }

  const checkExportedExpr = (expr: TS.Expression): StringPluginEntry[] => {
    const unwrapped = unwrapExpression(ts, expr)
    if (ts.isIdentifier(unwrapped) && functionDecls.has(unwrapped.text)) {
      const decl = functionDecls.get(unwrapped.text)!
      return decl.body
        ? extractEntriesFromBlock(
            ts,
            decl.body,
            mutated,
            bindings,
            new Set(),
            0,
          )
        : []
    }
    return extractEntriesFromConfigExpr(
      ts,
      expr,
      mutated,
      bindings,
      new Set(),
      0,
    )
  }

  const touchesCjsExports = (node: TS.Node): boolean => {
    if (
      ts.isIdentifier(node) &&
      (node.text === 'exports' || node.text === 'module')
    ) {
      return true
    }
    return Boolean(ts.forEachChild(node, touchesCjsExports))
  }

  // Track the final effective export across all top-level statements so a
  // subsequent `module.exports.plugins = {}`, `module.exports = ...`, or
  // `Object.assign(module.exports, ...)` overrides an earlier assignment.
  let result: StringPluginEntry[] = []

  for (const stmt of sf.statements) {
    if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
      result = checkExportedExpr(stmt.expression)
      continue
    }

    if (
      ts.isFunctionDeclaration(stmt) &&
      stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
    ) {
      result = stmt.body
        ? extractEntriesFromBlock(
            ts,
            stmt.body,
            mutated,
            bindings,
            new Set(),
            0,
          )
        : []
      continue
    }

    if (
      ts.isExpressionStatement(stmt) &&
      ts.isBinaryExpression(stmt.expression) &&
      stmt.expression.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(stmt.expression.left)
    ) {
      const left = stmt.expression.left
      if (
        ts.isIdentifier(left.expression) &&
        left.expression.text === 'module' &&
        left.name.text === 'exports'
      ) {
        result = checkExportedExpr(stmt.expression.right)
        continue
      }
      if (
        ts.isIdentifier(left.expression) &&
        left.expression.text === 'exports' &&
        left.name.text === 'plugins'
      ) {
        result = extractEntriesFromPluginsExpr(
          ts,
          stmt.expression.right,
          bindings,
          new Set(),
          0,
        )
        continue
      }
      if (
        ts.isPropertyAccessExpression(left.expression) &&
        ts.isIdentifier(left.expression.expression) &&
        left.expression.expression.text === 'module' &&
        left.expression.name.text === 'exports' &&
        left.name.text === 'plugins'
      ) {
        result = extractEntriesFromPluginsExpr(
          ts,
          stmt.expression.right,
          bindings,
          new Set(),
          0,
        )
        continue
      }
    }

    if (result.length > 0 && touchesCjsExports(stmt)) {
      result = []
    }
  }

  return result
}

async function inspectPostcssConfigStatically(
  configPath: string,
): Promise<StringPluginEntry[]> {
  let source: string
  try {
    source = readFileSync(configPath, 'utf8')
  } catch {
    return []
  }

  const fileName = basename(configPath)
  const ext = extname(configPath)

  if (YAML_EXTENSIONS.has(ext)) {
    return extractYamlStringPluginEntries(source)
  }

  if (JSON_CONFIG_FILES.has(fileName)) {
    try {
      const parsed = JSON.parse(source)
      const config = fileName === 'package.json' ? parsed?.postcss : parsed
      return extractStringPluginEntries(config)
    } catch {
      // Non-JSON `.postcssrc` (e.g. YAML)
      if (fileName === '.postcssrc') {
        return extractYamlStringPluginEntries(source)
      }
      return []
    }
  }

  return extractJsTsStringPluginEntries(configPath, source)
}

export interface CheckPostcssConfigOptions {
  stopDir?: string
}

/**
 * Purely static, strictly sound, read-only preflight check for PostCSS configs
 * using Next.js's array-of-strings `plugins` shorthand (e.g.
 * `plugins: ['@tailwindcss/postcss']`), which causes Rsbuild's
 * `postcss-load-config` to fail with a cryptic TypeError.
 *
 * NEVER imports or executes user JS/TS configs — Rsbuild's `postcss-load-config`
 * remains the sole executor of user configs, guaranteeing zero double-execution,
 * zero side-effect regressions, and zero false positives. Uses the same
 * workspace boundary as Rsbuild >= 2.3 (`findWorkspaceRoot`) and skips empty
 * files (matching `lilconfig`).
 */
export async function checkPostcssConfig(
  searchRoot: string,
  options: CheckPostcssConfigOptions = {},
): Promise<void> {
  if (!searchRoot) return
  const configPath = findPostcssConfig(searchRoot, options.stopDir)
  if (!configPath) return

  const stringPlugins = await inspectPostcssConfigStatically(configPath)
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
