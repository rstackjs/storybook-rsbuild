import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packagesDir = join(rootDir, 'packages')

const EXPECTED_HOMEPAGE = 'https://storybook.rsbuild.rs'
const EXPECTED_BUGS_URL = 'https://github.com/rstackjs/storybook-rsbuild/issues'
const EXPECTED_REPO_TYPE = 'git'
const EXPECTED_REPO_URL = 'https://github.com/rstackjs/storybook-rsbuild'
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

function globToRegExp(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
    .replace(/\*\*\//g, '__GLOBSTAR_SLASH__')
    .replace(/\*\*/g, '__GLOBSTAR__')
    .replace(/\*/g, '[^/]*')
    .replace(/__GLOBSTAR_SLASH__/g, '(?:.*/)?')
    .replace(/__GLOBSTAR__/g, '.*')
  return new RegExp(`^${escaped}$`)
}

function matchesFilesPattern(relPath: string, rawPattern: string): boolean {
  const pattern = rawPattern.replace(/^\.\//, '').replace(/\/+$/, '')
  if (!pattern.includes('*')) {
    return relPath === pattern || relPath.startsWith(`${pattern}/`)
  }
  return globToRegExp(pattern).test(relPath)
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

// 1. Every workspace package.json outside packages/ must be private so
// `pnpm -r publish` can never publish sandboxes, scripts, or website.
let privateChecked = 0
for (const workspaceDir of NON_PUBLISHABLE_WORKSPACES) {
  const fullWorkspaceDir = join(rootDir, workspaceDir)
  if (!existsSync(fullWorkspaceDir)) continue
  const manifests: string[] = []
  findWorkspacePackageJsons(fullWorkspaceDir, manifests)
  for (const manifestPath of manifests.sort()) {
    privateChecked += 1
    const pkg = readJson(manifestPath)
    if (pkg.private !== true) {
      const rel = manifestPath.slice(rootDir.length + 1)
      issues.push(
        `[${rel}] must set "private": true to prevent accidental npm publish`,
      )
    }
  }
}

// 2. Publishable packages under packages/* must share consistent metadata,
// omit deprecated fields, and include all non-dist export targets in `files`.
let publishableChecked = 0
for (const dir of readdirSync(packagesDir).sort()) {
  const pkgDir = join(packagesDir, dir)
  const pkgPath = join(pkgDir, 'package.json')
  if (!existsSync(pkgPath)) continue

  const pkg = readJson(pkgPath)
  if (pkg.private === true) continue

  publishableChecked += 1
  const label = pkg.name ?? `packages/${dir}`

  if (pkg.engines?.node !== expectedNodeEngine) {
    issues.push(
      `[${label}] engines.node should be ${JSON.stringify(expectedNodeEngine)} (got ${JSON.stringify(pkg.engines?.node)})`,
    )
  }
  if (pkg.homepage !== EXPECTED_HOMEPAGE) {
    issues.push(
      `[${label}] homepage should be ${JSON.stringify(EXPECTED_HOMEPAGE)} (got ${JSON.stringify(pkg.homepage)})`,
    )
  }
  if (pkg.bugs?.url !== EXPECTED_BUGS_URL) {
    issues.push(
      `[${label}] bugs.url should be ${JSON.stringify(EXPECTED_BUGS_URL)} (got ${JSON.stringify(pkg.bugs?.url)})`,
    )
  }
  if (pkg.repository?.type !== EXPECTED_REPO_TYPE) {
    issues.push(
      `[${label}] repository.type should be ${JSON.stringify(EXPECTED_REPO_TYPE)} (got ${JSON.stringify(pkg.repository?.type)})`,
    )
  }
  if (pkg.repository?.url !== EXPECTED_REPO_URL) {
    issues.push(
      `[${label}] repository.url should be ${JSON.stringify(EXPECTED_REPO_URL)} (got ${JSON.stringify(pkg.repository?.url)})`,
    )
  }
  const expectedDirectory = `packages/${dir}`
  if (pkg.repository?.directory !== expectedDirectory) {
    issues.push(
      `[${label}] repository.directory should be ${JSON.stringify(expectedDirectory)} (got ${JSON.stringify(pkg.repository?.directory)})`,
    )
  }
  if (pkg.publishConfig?.access !== EXPECTED_PUBLISH_ACCESS) {
    issues.push(
      `[${label}] publishConfig.access should be ${JSON.stringify(EXPECTED_PUBLISH_ACCESS)} (got ${JSON.stringify(pkg.publishConfig?.access)})`,
    )
  }
  if (pkg.license !== EXPECTED_LICENSE) {
    issues.push(
      `[${label}] license should be ${JSON.stringify(EXPECTED_LICENSE)} (got ${JSON.stringify(pkg.license)})`,
    )
  }
  if ('bundler' in pkg) {
    issues.push(`[${label}] deprecated "bundler" field must be removed`)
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
