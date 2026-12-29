import { expect, test } from '@playwright/test'
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, rm, symlink } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const repoRoot = path.resolve(__dirname, '../..')
const sandboxDir = path.join(repoRoot, 'sandboxes/react-testing')
const e2eConfigPath = path.join(sandboxDir, 'rstest-e2e/rstest.e2e.config.ts')
const markerScriptPath = path.join(
  sandboxDir,
  'rstest-e2e/storybook-script-marker.mjs',
)

const sandboxRequire = createRequire(path.join(sandboxDir, 'package.json'))
const rstestPkgPath = sandboxRequire.resolve('@rstest/core/package.json')
const rstestPkg = JSON.parse(readFileSync(rstestPkgPath, 'utf8')) as {
  bin: string | Record<string, string>
}
const rstestBinRel =
  typeof rstestPkg.bin === 'string' ? rstestPkg.bin : rstestPkg.bin.rstest
const rstestBin = path.resolve(path.dirname(rstestPkgPath), rstestBinRel)

interface ReportCase {
  fullName: string
  name: string
  parentNames?: string[]
  testPath: string
  status: string
  meta?: Record<string, unknown>
  errors?: Array<{ message: string; name?: string }>
}

interface ReportDump {
  cases: ReportCase[]
  status?: string
  summary?: {
    tests?: { total: number; passed: number; failed: number; skipped: number }
    files?: { total: number; failed: number }
  }
  coverageFiles: string[]
  unhandledErrors: Array<{ message: string; name?: string }>
}

async function runRstest({
  args = [],
  env = {},
  allowFailure = false,
}: {
  args?: string[]
  env?: Record<string, string>
  allowFailure?: boolean
}): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(
      process.execPath,
      [rstestBin, 'run', ...args],
      {
        cwd: sandboxDir,
        env: {
          ...process.env,
          ...env,
        },
        maxBuffer: 20 * 1024 * 1024,
      },
    )
    return { exitCode: 0, stdout, stderr }
  } catch (error: unknown) {
    const err = error as {
      code?: number | string
      stdout?: string
      stderr?: string
    }
    if (!allowFailure) {
      throw new Error(
        `rstest run failed (exit ${String(err.code)}):\nSTDOUT:\n${err.stdout ?? ''}\nSTDERR:\n${err.stderr ?? ''}`,
        { cause: error },
      )
    }
    return {
      exitCode: typeof err.code === 'number' ? err.code : 1,
      stdout: err.stdout ?? '',
      stderr: err.stderr ?? '',
    }
  }
}

async function readReport(reportPath: string): Promise<ReportDump> {
  return JSON.parse(await readFile(reportPath, 'utf8')) as ReportDump
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== 'ESRCH'
  }
}

async function waitForProcessExit(
  pid: number,
  timeoutMs = 3000,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (isProcessAlive(pid) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  return !isProcessAlive(pid)
}

test.describe.serial('addon-rstest browser mode', () => {
  let tempDir: string

  test.beforeAll(async () => {
    tempDir = await mkdtemp(path.join(tmpdir(), 'addon-rstest-e2e-'))
  })

  test.afterAll(async () => {
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true })
    }
  })

  test('runs default sandbox stories via rsbuild.config inheritance and collects V8 coverage', async () => {
    // 1. Verify the default user-facing `rstest.config.ts` works with zero duplicated React plugin.
    const defaultRun = await runRstest({})
    expect(defaultRun.exitCode).toBe(0)

    // 2. Verify explicit pluginReact() deduplication + V8 coverage alongside inherited rsbuild.config.ts.
    const reportPath = path.join(tempDir, 'coverage-report.json')
    const coverageDir = path.join(tempDir, 'coverage-v8')
    const covRun = await runRstest({
      args: ['--config', e2eConfigPath],
      env: {
        RSTEST_E2E_CONFIG_DIR: '.storybook',
        RSTEST_E2E_REPORT_PATH: reportPath,
        RSTEST_E2E_COVERAGE_DIR: coverageDir,
        RSTEST_E2E_EXPLICIT_REACT: '1',
      },
    })
    expect(covRun.exitCode).toBe(0)

    const report = await readReport(reportPath)
    expect(report.status).toBe('passed')
    expect(report.summary?.tests?.passed).toBeGreaterThanOrEqual(9)
    expect(report.summary?.tests?.failed).toBe(0)
    expect(report.unhandledErrors).toEqual([])
    expect(
      report.coverageFiles.some((file) =>
        file.replaceAll('\\', '/').endsWith('src/stories/Button.tsx'),
      ),
    ).toBe(true)
    expect(existsSync(path.join(coverageDir, 'coverage-final.json'))).toBe(true)
  })

  test('supports preview annotations, initialGlobals, cross-story dedupe, MDX stub, staticDirs, HTML injection, viewport, tags, and task.meta', async () => {
    const reportPath = path.join(tempDir, 'scenarios-report.json')
    const result = await runRstest({
      args: ['--config', e2eConfigPath],
      env: {
        RSTEST_E2E_CONFIG_DIR: 'rstest-e2e/.storybook-scenarios',
        // Nested configDir inherits pluginReact() from workingDir's rsbuild.config.ts.
        RSTEST_E2E_EXPLICIT_REACT: '0',
        RSTEST_E2E_REPORT_PATH: reportPath,
        RSTEST_E2E_SKIP_TAGS: 'skip',
        RSTEST_E2E_INITIAL_GLOBALS: JSON.stringify({ theme: 'dark' }),
      },
    })
    expect(result.exitCode).toBe(0)

    const report = await readReport(reportPath)
    expect(report.status).toBe('passed')
    expect(report.summary?.tests?.failed).toBe(0)
    expect(report.unhandledErrors).toEqual([])

    const byName = new Map(report.cases.map((c) => [c.name, c]))

    // Cross-story import dedupe: TargetStory runs exactly once, not duplicated under consumer.
    const targetRuns = report.cases.filter((c) => c.name === 'Target Story')
    expect(targetRuns).toHaveLength(1)
    expect(targetRuns[0].status).toBe('passed')
    expect(byName.get('Consumer Story')?.status).toBe('passed')

    // Preview annotations + initialGlobals, MDX stub, staticDirs, previewHead/Body, viewports.
    for (const expectedPassed of [
      'Preview Annotations And Initial Globals',
      'Stubbed Mdx Import',
      'Static Dirs Fetch',
      'Preview Head Body And Framework Options',
      'Default Viewport',
      'Mobile Viewport',
      'Custom Viewport',
    ]) {
      expect(byName.get(expectedPassed)?.status).toBe('passed')
    }

    // Tags: !test excluded, skip marked skipped, included writes task.meta + reports.
    expect(byName.has('Excluded By Tag')).toBe(false)
    expect(byName.has('Only Excluded')).toBe(false)
    expect(byName.get('Skipped By Tag')?.status).toBe('skipped')

    const included = byName.get('Included With Report')
    expect(included?.status).toBe('passed')
    expect(included?.meta).toMatchObject({
      storyId: 'e2e-tagsandmeta--included-with-report',
      componentPath: '../../src/stories/Button',
      componentName: 'Button',
      reports: [
        {
          type: 'e2e-a11y',
          version: 1,
          result: { violations: 0, passes: 3 },
          status: 'passed',
        },
      ],
    })
  })

  test('rewrites failed story error messages with a custom Storybook debug URL', async () => {
    const reportPath = path.join(tempDir, 'failing-report.json')
    const result = await runRstest({
      args: ['--config', e2eConfigPath],
      env: {
        RSTEST_E2E_CONFIG_DIR: 'rstest-e2e/.storybook-failing',
        RSTEST_E2E_REPORT_PATH: reportPath,
        RSTEST_E2E_STORYBOOK_URL: 'http://localhost:6099/',
      },
      allowFailure: true,
    })
    expect(result.exitCode).not.toBe(0)

    const report = await readReport(reportPath)
    expect(report.status).toBe('failed')
    expect(report.cases).toHaveLength(1)
    expect(report.cases[0].status).toBe('failed')
    expect(report.cases[0].meta?.storyId).toBe(
      'e2e-failingstory--intentional-failure',
    )
    expect(report.cases[0].errors?.[0]?.message).toContain(
      'Click to debug the error directly in Storybook: http://localhost:6099/?path=/story/e2e-failingstory--intentional-failure&addonPanel=storybook/test/panel',
    )
  })

  test('supports CSF 4 definePreview, meta.story, and story.test', async () => {
    const reportPath = path.join(tempDir, 'csf4-report.json')
    const result = await runRstest({
      args: ['--config', e2eConfigPath],
      env: {
        RSTEST_E2E_CONFIG_DIR: 'rstest-e2e/.storybook-csf4',
        RSTEST_E2E_REPORT_PATH: reportPath,
      },
    })
    expect(result.exitCode).toBe(0)

    const report = await readReport(reportPath)
    expect(report.status).toBe('passed')
    expect(report.summary?.tests?.passed).toBe(3)
    expect(report.cases.map((c) => c.name).sort()).toEqual([
      'base story',
      'handles click interaction',
      'renders CSF4 label and preview param',
    ])
  })

  test('supports sb.mock() spy coexistence alongside rs.mock()', async () => {
    const reportPath = path.join(tempDir, 'mocking-report.json')
    const result = await runRstest({
      args: ['--config', e2eConfigPath],
      env: {
        RSTEST_E2E_CONFIG_DIR: 'rstest-e2e/.storybook-mock',
        RSTEST_E2E_REPORT_PATH: reportPath,
      },
    })
    expect(result.exitCode).toBe(0)

    const report = await readReport(reportPath)
    expect(report.status).toBe('passed')
    expect(report.summary?.tests?.passed).toBe(1)
    expect(report.cases[0].name).toBe('Sb Mock Spy And Rs Mock')
  })

  test('supports visual screenshot testing via toMatchScreenshot()', async () => {
    const screenshotDir = path.join(
      sandboxDir,
      'node_modules/.cache/addon-rstest-e2e-screenshots',
    )
    const createReportPath = path.join(tempDir, 'screenshot-create.json')
    const verifyReportPath = path.join(tempDir, 'screenshot-verify.json')

    await rm(screenshotDir, { recursive: true, force: true })
    try {
      const createRun = await runRstest({
        args: ['--config', e2eConfigPath, '--update'],
        env: {
          RSTEST_E2E_CONFIG_DIR: 'rstest-e2e/.storybook-screenshot',
          RSTEST_E2E_REPORT_PATH: createReportPath,
          RSTEST_E2E_SCREENSHOT_DIR: screenshotDir,
        },
      })
      expect(createRun.exitCode).toBe(0)

      const verifyRun = await runRstest({
        args: ['--config', e2eConfigPath],
        env: {
          RSTEST_E2E_CONFIG_DIR: 'rstest-e2e/.storybook-screenshot',
          RSTEST_E2E_REPORT_PATH: verifyReportPath,
          RSTEST_E2E_SCREENSHOT_DIR: screenshotDir,
        },
      })
      expect(verifyRun.exitCode).toBe(0)

      const report = await readReport(verifyReportPath)
      expect(report.status).toBe('passed')
      expect(report.summary?.tests?.passed).toBe(1)
      expect(report.cases[0].name).toBe('Visual Button')
    } finally {
      await rm(screenshotDir, { recursive: true, force: true })
    }
  })

  test('starts and tears down storybookScript in globalSetup without leaking it to browser env', async () => {
    const reportPath = path.join(tempDir, 'global-setup-report.json')
    const markerPath = path.join(tempDir, 'storybook-script.pid')
    let spawnedPid: number | undefined

    try {
      const result = await runRstest({
        args: ['--config', e2eConfigPath],
        env: {
          RSTEST_E2E_CONFIG_DIR: 'rstest-e2e/.storybook-global-setup',
          RSTEST_E2E_REPORT_PATH: reportPath,
          RSTEST_E2E_STORYBOOK_URL: 'http://127.0.0.1:1',
          RSTEST_E2E_STORYBOOK_SCRIPT: `${JSON.stringify(process.execPath)} ${JSON.stringify(markerScriptPath)} ${JSON.stringify(markerPath)}`,
        },
      })
      expect(result.exitCode).toBe(0)

      const report = await readReport(reportPath)
      expect(report.status).toBe('passed')
      expect(report.summary?.tests?.passed).toBe(1)
      expect(report.cases[0].name).toBe(
        'Does Not Leak Storybook Script To Browser',
      )

      expect(existsSync(markerPath)).toBe(true)
      const pids = (await readFile(markerPath, 'utf8'))
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(Number)
      expect(pids).toHaveLength(1)
      spawnedPid = pids[0]
      expect(Number.isInteger(spawnedPid) && spawnedPid > 0).toBe(true)
      expect(await waitForProcessExit(spawnedPid)).toBe(true)
    } finally {
      if (spawnedPid) {
        try {
          process.kill(spawnedPid, 'SIGKILL')
        } catch {
          // Process already exited.
        }
      }
    }
  })

  test('runs globalSetup from a node_modules install path and deduplicates shared storybookUrl across projects', async () => {
    const reportPath = path.join(tempDir, 'node-modules-global-setup.json')
    const markerPath = path.join(tempDir, 'node-modules-storybook-script.pids')
    const addonInstallDir = path.join(
      tempDir,
      'node_modules/storybook-addon-rstest',
    )
    const addonPkgRoot = path.join(repoRoot, 'packages/addon-rstest')
    let spawnedPids: number[] = []

    await mkdir(addonInstallDir, { recursive: true })
    await cp(
      path.join(addonPkgRoot, 'dist'),
      path.join(addonInstallDir, 'dist'),
      { recursive: true },
    )
    await cp(
      path.join(addonPkgRoot, 'package.json'),
      path.join(addonInstallDir, 'package.json'),
    )
    await symlink(
      path.join(addonPkgRoot, 'node_modules'),
      path.join(addonInstallDir, 'node_modules'),
      process.platform === 'win32' ? 'junction' : 'dir',
    )

    try {
      const result = await runRstest({
        args: ['--config', e2eConfigPath],
        env: {
          RSTEST_E2E_CONFIG_DIR: 'rstest-e2e/.storybook-global-setup',
          RSTEST_E2E_REPORT_PATH: reportPath,
          RSTEST_E2E_STORYBOOK_URL: 'http://127.0.0.1:1/',
          RSTEST_E2E_STORYBOOK_SCRIPT: `${JSON.stringify(process.execPath)} ${JSON.stringify(markerScriptPath)} ${JSON.stringify(markerPath)}`,
          RSTEST_E2E_ADDON_PLUGIN_ENTRY: path.join(
            addonInstallDir,
            'dist/rstest-plugin/index.js',
          ),
          RSTEST_E2E_DUPLICATE_PROJECT: '1',
        },
      })
      expect(result.exitCode).toBe(0)

      const report = await readReport(reportPath)
      expect(report.status).toBe('passed')
      expect(report.summary?.tests?.passed).toBe(2)

      expect(existsSync(markerPath)).toBe(true)
      spawnedPids = (await readFile(markerPath, 'utf8'))
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(Number)
      expect(spawnedPids).toHaveLength(1)
      expect(Number.isInteger(spawnedPids[0]) && spawnedPids[0] > 0).toBe(true)
      expect(await waitForProcessExit(spawnedPids[0])).toBe(true)
    } finally {
      for (const pid of spawnedPids) {
        try {
          process.kill(pid, 'SIGKILL')
        } catch {
          // Process already exited.
        }
      }
    }
  })

  test('compiles real MDX imports when disableAddonDocs is false', async () => {
    const reportPath = path.join(tempDir, 'mdx-live-report.json')
    const result = await runRstest({
      args: ['--config', e2eConfigPath],
      env: {
        RSTEST_E2E_CONFIG_DIR: 'rstest-e2e/.storybook-mdx',
        RSTEST_E2E_REPORT_PATH: reportPath,
        RSTEST_E2E_DISABLE_ADDON_DOCS: '0',
      },
    })
    expect(result.exitCode).toBe(0)

    const report = await readReport(reportPath)
    expect(report.status).toBe('passed')
    expect(report.summary?.tests?.passed).toBe(1)
    expect(report.cases[0].name).toBe('Live Compiled Mdx')
  })
})
