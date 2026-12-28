import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'pathe'
import { afterEach, describe, expect, it, rs } from 'rstack/test'
import type { JsPackageManager } from 'storybook/internal/common'
import postInstall, {
  collectMissingDependencies,
  getTemplateConfigDir,
} from '../src/postinstall'

const tempDirs: string[] = []

async function createTempProject(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'addon-rstest-postinstall-'))
  tempDirs.push(dir)
  await mkdir(join(dir, '.storybook'), { recursive: true })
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
})
