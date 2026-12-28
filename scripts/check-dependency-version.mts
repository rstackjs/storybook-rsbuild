import { CDVC } from 'check-dependency-version-consistency'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'pathe'

const __filename = fileURLToPath(import.meta.url)
const root = path.resolve(path.dirname(__filename), '..')

// Next.js 16 (`packages/framework-nextjs`, `sandboxes/nextjs`) and the Rspress
// v2 docs site (`website`) target React 19 while the rest of the repo stays on
// React 18. Only React 19 version splits are exempted here; every other
// dependency in those packages (storybook, @rsbuild/*, typescript, postcss,
// @microsoft/api-extractor, etc.) is checked strictly across the whole repo.
const REACT_19_DEPS = new Set([
  'react',
  'react-dom',
  '@types/react',
  '@types/react-dom',
])
const REACT_19_COHORTS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['packages/framework-nextjs', 'sandboxes/nextjs']),
  new Set(['website']),
]

function cohortForPackage(pathRelative: string): number {
  const pkgDir = pathRelative
    .replaceAll('\\', '/')
    .replace(/\/package\.json$/, '')
  for (let i = 0; i < REACT_19_COHORTS.length; i++) {
    if (REACT_19_COHORTS[i].has(pkgDir)) return i + 1
  }
  return 0
}

function parseMajorVersion(version: string): number | null {
  const match = /^(?:[~^])?(\d+)\./.exec(version.trim())
  return match ? Number(match[1]) : null
}

function isAllowedReact19Split(
  dep: ReturnType<CDVC['getDependencies']>[number],
): boolean {
  if (!REACT_19_DEPS.has(dep.name)) return false
  const versionsByCohort = new Map<number, Set<string>>()
  for (const entry of dep.versions) {
    const major = parseMajorVersion(entry.version)
    for (const pkg of entry.packages) {
      const cohort = cohortForPackage(pkg.pathRelative)
      const expectedMajor = cohort === 0 ? 18 : 19
      if (major !== expectedMajor) return false
      let versions = versionsByCohort.get(cohort)
      if (!versions) {
        versions = new Set()
        versionsByCohort.set(cohort, versions)
      }
      versions.add(entry.version)
      if (versions.size > 1) return false
    }
  }
  return true
}

function checkDepTypes(
  depType: ('dependencies' | 'devDependencies')[],
  filter?: (dep: ReturnType<CDVC['getDependencies']>[number]) => boolean,
): boolean {
  const cdvc = new CDVC(root, { depType })
  const unexpected = cdvc
    .getDependencies()
    .filter(
      (dep) =>
        (!filter || filter(dep)) &&
        dep.isMismatching &&
        !isAllowedReact19Split(dep),
    )
  if (unexpected.length === 0) return false
  for (const dep of unexpected) {
    console.error(
      `Dependency "${dep.name}" (${depType.join(', ')}) has mismatching versions:`,
    )
    for (const entry of dep.versions) {
      const pkgs = entry.packages.map((p) => p.pathRelative).join(', ')
      console.error(`  ${entry.version}: ${pkgs}`)
    }
  }
  return true
}

let mismatch = false

// === dependencies ===
if (checkDepTypes(['dependencies'])) {
  mismatch = true
}

// === devDependencies ===
if (checkDepTypes(['devDependencies'])) {
  mismatch = true
}

// === React 19 cohort consistency across dependencies + devDependencies combined ===
// Catches mismatches when one package in a cohort lists react/react-dom in
// `dependencies` (e.g. sandboxes/nextjs) and another lists it in `devDependencies`
// (e.g. packages/framework-nextjs), or if any cohort drifts off React 18 / 19.
if (
  checkDepTypes(['dependencies', 'devDependencies'], (dep) =>
    REACT_19_DEPS.has(dep.name),
  )
) {
  mismatch = true
}

// === peerDependencies ===
const cdvcPeerDev = new CDVC(root, {
  depType: ['peerDependencies'],
})

// === optionalDependencies & resolutions ===
const cdvcOptRes = new CDVC(root, {
  depType: ['optionalDependencies', 'resolutions'],
})

const optRes = cdvcOptRes.hasMismatchingDependencies
if (optRes) {
  mismatch = true
  console.log(cdvcOptRes.toMismatchSummary())
}

const peer = cdvcPeerDev.hasMismatchingDependencies
if (peer) {
  mismatch = true
  console.log(cdvcPeerDev.toMismatchSummary())
}

// === framework peer `storybook` must match bundled @storybook/<renderer>'s own peer ===
// Rationale: under pnpm, if a framework package declares a broader `storybook` peer range
// than the nested `@storybook/<renderer>` it depends on, consumers can end up with two
// copies of `storybook` in the virtual store (the "doppelganger"). Keep them aligned.
// See: https://pnpm.io/how-peers-are-resolved
const packagesDir = path.join(root, 'packages')
for (const entry of fs.readdirSync(packagesDir)) {
  const pkgPath = path.join(packagesDir, entry, 'package.json')
  if (!fs.existsSync(pkgPath)) continue
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
  const ownPeer = pkg.peerDependencies?.storybook
  if (!ownPeer) continue
  const rendererDep = Object.keys(pkg.dependencies ?? {}).find((d) =>
    d.startsWith('@storybook/'),
  )
  if (!rendererDep) continue
  const rendererPkgPath = path.join(
    packagesDir,
    entry,
    'node_modules',
    ...rendererDep.split('/'),
    'package.json',
  )
  if (!fs.existsSync(rendererPkgPath)) {
    mismatch = true
    console.error(
      `[${pkg.name}] cannot locate installed ${rendererDep} — run \`pnpm install\` before this check`,
    )
    continue
  }
  const rendererPkg = JSON.parse(fs.readFileSync(rendererPkgPath, 'utf8'))
  const rendererPeer = rendererPkg.peerDependencies?.storybook
  if (rendererPeer && ownPeer !== rendererPeer) {
    mismatch = true
    console.error(
      `[${pkg.name}] peerDependencies.storybook "${ownPeer}" ` +
        `must equal ${rendererDep}@${rendererPkg.version} peer "${rendererPeer}" ` +
        `to avoid pnpm doppelganger`,
    )
  }
}

if (mismatch) {
  console.error('Dependency version mismatches found.')
  process.exit(1)
} else {
  console.log('No dependency version mismatches found.')
}
