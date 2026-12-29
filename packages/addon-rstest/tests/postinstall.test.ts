import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'pathe'
import { afterEach, describe, expect, it, rs } from 'rstack/test'
import type { JsPackageManager } from 'storybook/internal/common'
import postInstall, {
  collectMissingDependencies,
  getTemplateConfigDir,
  isCompatibleRstestVersion,
  validateCompatibility,
} from '../src/postinstall'

const tempDirs: string[] = []

async function createTempProject(
  mainConfigContent = `export default {\n  stories: ['../src/**/*.stories.tsx'],\n  framework: 'storybook-react-rsbuild',\n};\n`,
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'addon-rstest-postinstall-'))
  tempDirs.push(dir)
  await mkdir(join(dir, '.storybook'), { recursive: true })
  if (mainConfigContent) {
    await writeFile(join(dir, '.storybook/main.ts'), mainConfigContent)
  }
  await writeFile(
    join(dir, 'package.json'),
    JSON.stringify(
      {
        name: 'test-app',
        private: true,
        devDependencies: { typescript: '^5.9.0' },
      },
      null,
      2,
    ),
  )
  await writeFile(join(dir, 'tsconfig.json'), '{}\n')
  return dir
}

const createSilentLogger = () => ({
  step: rs.fn(),
  log: rs.fn(),
  warn: rs.fn(),
  error: rs.fn(),
})

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('getTemplateConfigDir', () => {
  it('computes relative configDir from the config file directory', () => {
    expect(
      getTemplateConfigDir(
        '/repo/apps/web/rstest.config.ts',
        '/repo/apps/web/.storybook',
      ),
    ).toBe('.storybook')

    expect(
      getTemplateConfigDir(
        '/repo/rstest.config.ts',
        '/repo/apps/web/.storybook',
      ),
    ).toBe('apps/web/.storybook')
  })
})

describe('collectMissingDependencies', () => {
  it('collects missing rstest, browser, playwright, and v8 coverage dependencies', async () => {
    const pm = {
      getInstalledVersion: rs.fn(async (pkg: string) =>
        pkg === 'playwright' ? '1.66.0' : null,
      ),
    } as unknown as JsPackageManager

    const result = await collectMissingDependencies(pm)
    expect(result).toEqual({
      dependencies: [
        '@rstest/core@^1.0.0',
        '@rstest/browser@^1.0.0',
        '@rstest/coverage-v8@^1.0.0',
      ],
      needsCoverageProvider: true,
    })
  })

  it('skips coverage-v8 when istanbul coverage provider is already installed', async () => {
    const pm = {
      getInstalledVersion: rs.fn(async (pkg: string) =>
        pkg === '@rstest/coverage-istanbul' ? '1.0.0' : '1.0.0',
      ),
    } as unknown as JsPackageManager

    const result = await collectMissingDependencies(pm)
    expect(result).toEqual({
      dependencies: [],
      needsCoverageProvider: false,
    })
  })
})

describe('postInstall', () => {
  it('creates rstest.config.ts and rstest.shims.d.ts when no config exists', async () => {
    const dir = await createTempProject()
    const logger = createSilentLogger()

    await postInstall({
      configDir: join(dir, '.storybook'),
      skipDependencyManagement: true,
      logger: logger as never,
    })

    const configPath = join(dir, 'rstest.config.ts')
    const shimsPath = join(dir, 'rstest.shims.d.ts')
    expect(existsSync(configPath)).toBe(true)
    expect(existsSync(shimsPath)).toBe(true)

    const configContent = await readFile(configPath, 'utf8')
    expect(configContent).toContain('storybook-addon-rstest/rstest-plugin')
    expect(configContent).toContain("name: 'storybook'")
    expect(configContent).toContain("browserName: 'chromium'")
    expect(configContent).toContain('screenshotFailures: false')

    const shimsContent = await readFile(shimsPath, 'utf8')
    expect(shimsContent).toContain('@rstest/browser')
  })

  it('updates an existing rstest.config.ts and skips on idempotent re-run', async () => {
    const dir = await createTempProject()
    const configPath = join(dir, 'rstest.config.ts')
    await writeFile(
      configPath,
      `import { defineConfig } from '@rstest/core'\n\nexport default defineConfig({\n  testEnvironment: 'jsdom',\n})\n`,
    )

    const firstLogger = createSilentLogger()
    await postInstall({
      configDir: join(dir, '.storybook'),
      skipDependencyManagement: true,
      logger: firstLogger as never,
    })

    const updated = await readFile(configPath, 'utf8')
    expect(updated).toContain("name: 'unit'")
    expect(updated).toContain("name: 'storybook'")

    const secondLogger = createSilentLogger()
    await postInstall({
      configDir: join(dir, '.storybook'),
      skipDependencyManagement: true,
      logger: secondLogger as never,
    })

    expect(await readFile(configPath, 'utf8')).toBe(updated)
    expect(secondLogger.step).toHaveBeenCalledWith(
      expect.stringContaining('already configured'),
    )
  })

  it('rejects non-Rsbuild Storybook setups before creating config files', async () => {
    const dir = await createTempProject(
      `export default {\n  stories: ['../src/**/*.stories.tsx'],\n  framework: '@storybook/react-vite',\n};\n`,
    )
    const logger = createSilentLogger()

    await expect(
      postInstall({
        configDir: join(dir, '.storybook'),
        skipDependencyManagement: true,
        logger: logger as never,
      }),
    ).rejects.toThrow(/Rsbuild-based Storybook framework/)

    expect(existsSync(join(dir, 'rstest.config.ts'))).toBe(false)
    expect(existsSync(join(dir, 'rstest.shims.d.ts'))).toBe(false)
    expect(logger.error).toHaveBeenCalled()
  })

  it('rejects incompatible pre-1.0 Rstest versions before mutating files', async () => {
    const dir = await createTempProject()
    await writeFile(
      join(dir, 'package.json'),
      JSON.stringify(
        {
          name: 'test-app',
          private: true,
          devDependencies: {
            '@rstest/core': '^0.9.5',
            typescript: '^5.9.0',
          },
        },
        null,
        2,
      ),
    )
    await mkdir(join(dir, 'node_modules/@rstest/core'), { recursive: true })
    await writeFile(
      join(dir, 'node_modules/@rstest/core/package.json'),
      JSON.stringify({ name: '@rstest/core', version: '0.9.5' }),
    )

    const logger = createSilentLogger()
    await expect(
      postInstall({
        configDir: join(dir, '.storybook'),
        skipDependencyManagement: true,
        logger: logger as never,
      }),
    ).rejects.toThrow(/@rstest\/core@\^?0\.9\.5 is not supported/)

    expect(existsSync(join(dir, 'rstest.config.ts'))).toBe(false)
    expect(existsSync(join(dir, 'rstest.shims.d.ts'))).toBe(false)
  })
})

describe('isCompatibleRstestVersion & validateCompatibility', () => {
  it('checks semver >= 1.0.0 compatibility', () => {
    expect(isCompatibleRstestVersion('1.0.0')).toBe(true)
    expect(isCompatibleRstestVersion('^1.0.0')).toBe(true)
    expect(isCompatibleRstestVersion('>= 1.0.0 <2.0.0')).toBe(true)
    expect(isCompatibleRstestVersion('1.2.0-rc.1')).toBe(true)
    expect(isCompatibleRstestVersion('2.0.0')).toBe(true)
    expect(isCompatibleRstestVersion('workspace:*')).toBe(true)

    expect(isCompatibleRstestVersion('0.9.5')).toBe(false)
    expect(isCompatibleRstestVersion('0.7.9')).toBe(false)
    expect(isCompatibleRstestVersion('1.0.0-rc.1')).toBe(false)
    expect(isCompatibleRstestVersion('<1.0.0')).toBe(false)
    expect(isCompatibleRstestVersion('')).toBe(false)
  })

  it('validates Rsbuild builders/frameworks and installed Rstest versions', async () => {
    const pmValid = {
      getInstalledVersion: rs.fn(async () => '1.0.0'),
    } as unknown as JsPackageManager

    for (const mainContent of [
      `export default { framework: 'storybook-react-rsbuild' };\n`,
      `export default { framework: 'storybook-preact-rsbuild' };\n`,
      `export default { core: { builder: 'storybook-builder-rsbuild' } };\n`,
    ]) {
      const dir = await createTempProject(mainContent)
      const result = await validateCompatibility({
        configDir: join(dir, '.storybook'),
        packageManager: pmValid,
      })
      expect(result).toEqual({ compatible: true, reasons: [] })
    }

    const viteBuilderDir = await createTempProject(
      `export default { core: { builder: '@storybook/builder-vite' } };\n`,
    )
    const viteBuilderResult = await validateCompatibility({
      configDir: join(viteBuilderDir, '.storybook'),
      packageManager: pmValid,
    })
    expect(viteBuilderResult.compatible).toBe(false)
    expect(viteBuilderResult.reasons[0]).toContain('@storybook/builder-vite')

    const missingMainDir = await createTempProject('')
    const missingMainResult = await validateCompatibility({
      configDir: join(missingMainDir, '.storybook'),
      packageManager: pmValid,
    })
    expect(missingMainResult.compatible).toBe(false)

    const validDir = await createTempProject()
    const pmOldBrowser = {
      getInstalledVersion: rs.fn(async (pkg: string) =>
        pkg === '@rstest/browser' ? '0.7.9' : '1.0.0',
      ),
    } as unknown as JsPackageManager
    const oldBrowserResult = await validateCompatibility({
      configDir: join(validDir, '.storybook'),
      packageManager: pmOldBrowser,
    })
    expect(oldBrowserResult.compatible).toBe(false)
    expect(oldBrowserResult.reasons).toEqual([
      expect.stringContaining('@rstest/browser@0.7.9 is not supported'),
    ])
  })
})
