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
    const yamlEntries = entries.map(({ name }) => `  '${name}': {}`).join('\n')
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

function stripYamlScalar(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    return null
  }
  const quoted = /^(?:'([^']*)'|"([^"]*)")(?:\s+#.*)?$/.exec(trimmed)
  if (quoted) {
    return quoted[1] ?? quoted[2] ?? null
  }
  const withoutComment = trimmed.replace(/\s+#.*$/, '').trim()
  // Reject mapping items (e.g. `name: value`) or empty scalars.
  if (!withoutComment || withoutComment.includes(':')) {
    return null
  }
  return withoutComment
}

/**
 * Pure read-only static check for obvious array-of-strings `plugins` shorthand
 * in `.postcssrc.yaml` / `.postcssrc.yml` (never false-positives on valid YAML
 * object syntax or complex YAML structures).
 */
function extractYamlStringPluginEntries(source: string): StringPluginEntry[] {
  const lines = source.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const inlineMatch = /^plugins\s*:\s*\[([^\]]+)\](?:\s+#.*)?\s*$/.exec(line)
    if (inlineMatch) {
      const items = inlineMatch[1]
        .split(',')
        .map((part) => stripYamlScalar(part))
      if (
        items.length > 0 &&
        items.every((item): item is string => Boolean(item))
      ) {
        return dedupePluginEntries(items.map((name) => ({ name, options: {} })))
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
        const name = stripYamlScalar(seqMatch[1])
        if (!name) return []
        entries.push({ name, options: {} })
      }
      return dedupePluginEntries(entries)
    }
  }
  return []
}

type BindingsMap = Map<string, TS.Expression>

const MAX_AST_EVAL_DEPTH = 12

function unwrapExpression(ts: typeof TS, expr: TS.Expression): TS.Expression {
  let current = expr
  while (true) {
    if (ts.isParenthesizedExpression(current)) {
      current = current.expression
    } else if (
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

function getPropertyNameText(
  ts: typeof TS,
  name: TS.PropertyName,
): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name)) {
    return name.text
  }
  if (ts.isNoSubstitutionTemplateLiteral(name)) {
    return name.text
  }
  return null
}

function evalStaticValue(
  ts: typeof TS,
  expr: TS.Expression,
  bindings: BindingsMap,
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
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return { ok: true, value: true }
  }
  if (node.kind === ts.SyntaxKind.FalseKeyword) {
    return { ok: true, value: false }
  }
  if (node.kind === ts.SyntaxKind.NullKeyword) {
    return { ok: true, value: null }
  }
  if (ts.isPrefixUnaryExpression(node)) {
    const inner = evalStaticValue(ts, node.operand, bindings, seen, depth + 1)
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
    return evalStaticValue(ts, target, bindings, nextSeen, depth + 1)
  }
  if (ts.isArrayLiteralExpression(node)) {
    const arr: unknown[] = []
    for (const el of node.elements) {
      if (ts.isSpreadElement(el)) {
        const spreadVal = evalStaticValue(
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
        const elVal = evalStaticValue(ts, el, bindings, seen, depth + 1)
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
        const key = getPropertyNameText(ts, prop.name)
        if (key === null) return { ok: false }
        const val = evalStaticValue(
          ts,
          prop.initializer,
          bindings,
          seen,
          depth + 1,
        )
        if (!val.ok) return { ok: false }
        obj[key] = val.value
      } else if (ts.isShorthandPropertyAssignment(prop)) {
        const val = evalStaticValue(ts, prop.name, bindings, seen, depth + 1)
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
  bindings: BindingsMap,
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
          const evaluated = evalStaticValue(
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

function extractEntriesFromPluginsExpr(
  ts: typeof TS,
  expr: TS.Expression,
  bindings: BindingsMap,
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
    // Only flag a conditional when BOTH branches statically produce string
    // plugin arrays (never false-positive on `ctx.file ? ['tw'] : {}`).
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
    return []
  }

  // Handle common `[...].filter(Boolean)` / `[...].concat([...])` chains.
  if (
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression)
  ) {
    const method = node.expression.name.text
    if (method === 'filter') {
      return extractEntriesFromPluginsExpr(
        ts,
        node.expression.expression,
        bindings,
        seen,
        depth + 1,
      )
    }
    if (method === 'concat') {
      const base = extractEntriesFromPluginsExpr(
        ts,
        node.expression.expression,
        bindings,
        seen,
        depth + 1,
      )
      const rest = node.arguments.flatMap((arg) =>
        extractEntriesFromPluginsExpr(ts, arg, bindings, seen, depth + 1),
      )
      return dedupePluginEntries([...base, ...rest])
    }
  }

  return []
}

function collectBindings(
  ts: typeof TS,
  statements: readonly TS.Statement[],
  parentBindings?: BindingsMap,
): BindingsMap {
  const bindings: BindingsMap = new Map(parentBindings)
  for (const stmt of statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          bindings.set(decl.name.text, decl.initializer)
        }
      }
    }
  }
  return bindings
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
  parentBindings: BindingsMap,
  seen: Set<string>,
  depth: number,
): StringPluginEntry[] {
  const localBindings = collectBindings(ts, block.statements, parentBindings)
  const returnExprs = collectReturnExpressions(ts, block)
  if (returnExprs.length === 0) return []
  const allResults = returnExprs.map((ret) =>
    extractEntriesFromConfigExpr(ts, ret, localBindings, seen, depth + 1),
  )
  // Only flag when every return path statically produces string-plugin arrays.
  return allResults.every((r) => r.length > 0)
    ? dedupePluginEntries(allResults.flat())
    : []
}

function extractEntriesFromConfigExpr(
  ts: typeof TS,
  expr: TS.Expression,
  bindings: BindingsMap,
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
      bindings,
      nextSeen,
      depth + 1,
    )
  }

  if (ts.isObjectLiteralExpression(node)) {
    for (const prop of node.properties) {
      if (
        ts.isPropertyAssignment(prop) &&
        getPropertyNameText(ts, prop.name) === 'plugins'
      ) {
        return extractEntriesFromPluginsExpr(
          ts,
          prop.initializer,
          bindings,
          seen,
          depth + 1,
        )
      }
      if (
        ts.isShorthandPropertyAssignment(prop) &&
        prop.name.text === 'plugins'
      ) {
        return extractEntriesFromPluginsExpr(
          ts,
          prop.name,
          bindings,
          seen,
          depth + 1,
        )
      }
    }
    return []
  }

  if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) {
    if (!ts.isBlock(node.body)) {
      return extractEntriesFromConfigExpr(
        ts,
        node.body,
        bindings,
        seen,
        depth + 1,
      )
    }
    return extractEntriesFromBlock(ts, node.body, bindings, seen, depth)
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
 * Pure static AST inspection of JS/TS PostCSS configs via TypeScript's parser.
 * NEVER imports or executes user code, guaranteeing zero side effects, zero
 * double-execution, and immunity to comments (e.g. `/* ${ROOT} *\/`).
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

  const bindings = collectBindings(ts, sf.statements)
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
        ? extractEntriesFromBlock(ts, decl.body, bindings, new Set(), 0)
        : []
    }
    return extractEntriesFromConfigExpr(ts, expr, bindings, new Set(), 0)
  }

  for (const stmt of sf.statements) {
    // `export default ...`
    if (ts.isExportAssignment(stmt) && !stmt.isExportEquals) {
      return checkExportedExpr(stmt.expression)
    }

    // `export default function ...() { return ... }`
    if (
      ts.isFunctionDeclaration(stmt) &&
      stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword)
    ) {
      return stmt.body
        ? extractEntriesFromBlock(ts, stmt.body, bindings, new Set(), 0)
        : []
    }

    // `module.exports = ...` or `exports.plugins = ...`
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
        return checkExportedExpr(stmt.expression.right)
      }
      if (
        ts.isIdentifier(left.expression) &&
        left.expression.text === 'exports' &&
        left.name.text === 'plugins'
      ) {
        return extractEntriesFromPluginsExpr(
          ts,
          stmt.expression.right,
          bindings,
          new Set(),
          0,
        )
      }
    }
  }

  return []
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
 * Purely static, read-only preflight check for PostCSS configs using Next.js's
 * array-of-strings `plugins` shorthand (e.g. `plugins: ['@tailwindcss/postcss']`),
 * which causes Rsbuild's `postcss-load-config` to fail with a cryptic TypeError.
 *
 * NEVER imports or executes user JS/TS configs — Rsbuild's `postcss-load-config`
 * remains the sole executor of user configs, guaranteeing zero double-execution
 * or side-effect regressions. Uses the same workspace boundary as Rsbuild >= 2.3
 * (`findWorkspaceRoot`) and skips empty files (matching `lilconfig`).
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
