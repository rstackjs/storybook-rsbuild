import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, posix, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packagesDir = join(rootDir, 'packages')

const EXPECTED_HOMEPAGE = 'https://storybook.rsbuild.rs'
const EXPECTED_BUGS_URL = 'https://github.com/rstackjs/storybook-rsbuild/issues'
const EXPECTED_REPO_TYPE = 'git'
const EXPECTED_REPO_URL =
  'git+https://github.com/rstackjs/storybook-rsbuild.git'
const EXPECTED_PUBLISH_ACCESS = 'public'
const EXPECTED_LICENSE = 'MIT'

const NON_PUBLISHABLE_WORKSPACES = ['sandboxes', 'scripts', 'website']
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  'storybook-static',
  'doc_build',
  '.rstack',
  '.rslib',
])

interface PackageJson {
  name?: string
  private?: boolean
  engines?: { node?: string }
  homepage?: string
  bugs?: { url?: string }
  repository?: { type?: string; url?: string; directory?: string }
  publishConfig?: { access?: string }
  license?: string
  files?: string[]
  exports?: unknown
  bundler?: unknown
}

function readJson(filePath: string): PackageJson {
  return JSON.parse(readFileSync(filePath, 'utf8')) as PackageJson
}

function collectExportTargets(value: unknown, targets: Set<string>): void {
  if (typeof value === 'string') {
    targets.add(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectExportTargets(item, targets)
    }
    return
  }
  if (value && typeof value === 'object') {
    for (const nested of Object.values(value)) {
      collectExportTargets(nested, targets)
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasDtsTypesCondition(entry: unknown): boolean {
  return (
    isRecord(entry) &&
    typeof entry.types === 'string' &&
    entry.types.endsWith('.d.ts')
  )
}

function matchesFilesPattern(relPath: string, rawPattern: string): boolean {
  const pattern = rawPattern.replace(/^\.\//, '').replace(/\/+$/, '')
  return (
    relPath === pattern ||
    relPath.startsWith(`${pattern}/`) ||
    posix.matchesGlob(relPath, pattern)
  )
}

function isCoveredByFiles(relPath: string, files: string[]): boolean {
  let included = false
  for (const rawEntry of files) {
    const isNegated = rawEntry.startsWith('!')
    const pattern = isNegated ? rawEntry.slice(1) : rawEntry
    if (matchesFilesPattern(relPath, pattern)) {
      included = !isNegated
    }
  }
  return included
}

function findWorkspacePackageJsons(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue
    const fullPath = join(dir, entry.name)
    if (entry.isDirectory()) {
      findWorkspacePackageJsons(fullPath, out)
    } else if (entry.name === 'package.json') {
      out.push(fullPath)
    }
  }
}

const rootPkg = readJson(join(rootDir, 'package.json'))
const expectedNodeEngine = rootPkg.engines?.node
if (!expectedNodeEngine) {
  console.error('Root package.json is missing engines.node')
  process.exit(1)
}

const issues: string[] = []

// 1. Root package.json and every workspace package.json outside packages/ must
// be private so `pnpm -r publish` can never publish root, sandboxes, scripts, or website.
let privateChecked = 1
if (rootPkg.private !== true) {
  issues.push(
    '[package.json] must set "private": true to prevent accidental npm publish',
  )
}
for (const workspaceDir of NON_PUBLISHABLE_WORKSPACES) {
  const fullWorkspaceDir = join(rootDir, workspaceDir)
  if (!existsSync(fullWorkspaceDir)) continue
  const manifests: string[] = []
  findWorkspacePackageJsons(fullWorkspaceDir, manifests)
  for (const manifestPath of manifests.sort()) {
    privateChecked += 1
    const pkg = readJson(manifestPath)
    if (pkg.private !== true) {
      const rel = relative(rootDir, manifestPath)
      issues.push(
        `[${rel}] must set "private": true to prevent accidental npm publish`,
      )
    }
  }
}

// 2. Publishable packages under packages/* must share consistent metadata,
// omit deprecated fields, declare `.d.ts` types for `.` / `./node`, and
// include all non-dist export targets in `files`.
let publishableChecked = 0
for (const dir of readdirSync(packagesDir).sort()) {
  const pkgDir = join(packagesDir, dir)
  const pkgPath = join(pkgDir, 'package.json')
  if (!existsSync(pkgPath)) continue

  const pkg = readJson(pkgPath)
  if (pkg.private === true) continue

  publishableChecked += 1
  const label = pkg.name ?? `packages/${dir}`

  const expectedFields: [string, unknown, string][] = [
    ['engines.node', pkg.engines?.node, expectedNodeEngine],
    ['homepage', pkg.homepage, EXPECTED_HOMEPAGE],
    ['bugs.url', pkg.bugs?.url, EXPECTED_BUGS_URL],
    ['repository.type', pkg.repository?.type, EXPECTED_REPO_TYPE],
    ['repository.url', pkg.repository?.url, EXPECTED_REPO_URL],
    ['repository.directory', pkg.repository?.directory, `packages/${dir}`],
    [
      'publishConfig.access',
      pkg.publishConfig?.access,
      EXPECTED_PUBLISH_ACCESS,
    ],
    ['license', pkg.license, EXPECTED_LICENSE],
  ]
  for (const [field, actual, expected] of expectedFields) {
    if (actual !== expected) {
      issues.push(
        `[${label}] ${field} should be ${JSON.stringify(expected)} (got ${JSON.stringify(actual)})`,
      )
    }
  }
  if ('bundler' in pkg) {
    issues.push(`[${label}] deprecated "bundler" field must be removed`)
  }

  const exportsMap = isRecord(pkg.exports) ? pkg.exports : undefined
  // ATTW ignores `untyped-resolution` package-wide for packages with runtime-only
  // subpaths (`./preset`, loaders), so enforce `.d.ts` declarations on public typed
  // entrypoints directly here (publint verifies the referenced `.d.ts` files exist).
  if (!hasDtsTypesCondition(exportsMap?.['.'])) {
    issues.push(
      `[${label}] exports["."] must declare a ".d.ts" "types" condition`,
    )
  }
  if (
    exportsMap &&
    './node' in exportsMap &&
    !hasDtsTypesCondition(exportsMap['./node'])
  ) {
    issues.push(
      `[${label}] exports["./node"] must declare a ".d.ts" "types" condition`,
    )
  }

  const files = pkg.files ?? []
  const exportTargets = new Set<string>()
  collectExportTargets(pkg.exports, exportTargets)

  for (const rawTarget of exportTargets) {
    const relTarget = rawTarget.replace(/^\.\//, '')
    if (relTarget === 'package.json' || relTarget.startsWith('dist/')) {
      continue
    }
    if (!existsSync(join(pkgDir, relTarget))) {
      issues.push(
        `[${label}] export target "${rawTarget}" does not exist on disk`,
      )
    }
    if (!isCoveredByFiles(relTarget, files)) {
      issues.push(
        `[${label}] export target "${rawTarget}" is not covered by package.json#files`,
      )
    }
  }
}

if (issues.length > 0) {
  console.error('Package metadata check failed:')
  for (const issue of issues) {
    console.error(`- ${issue}`)
  }
  process.exit(1)
}

console.log(
  `Package metadata check passed (${publishableChecked} publishable packages, ${privateChecked} private workspace manifests).`,
)
