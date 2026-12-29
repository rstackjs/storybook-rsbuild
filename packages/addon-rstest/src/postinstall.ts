import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { dirname, join, relative, resolve } from 'pathe'
import {
  extractFrameworkPackageName,
  findConfigFile,
  formatFileContent,
  frameworkPackages,
  frameworkToBuilder,
  getProjectRoot,
  getStorybookInfo,
  type JsPackageManager,
  JsPackageManagerFactory,
  type PackageManagerName,
} from 'storybook/internal/common'
import {
  readConfig,
  restoreLineEndings,
  SourceEditor,
} from 'storybook/internal/csf-tools'
import {
  CLI_COLORS,
  logger as nodeLogger,
} from 'storybook/internal/node-logger'
import { SupportedBuilder } from 'storybook/internal/types'
import { dedent } from 'ts-dedent'
import { ADDON_NAME, DOCUMENTATION_URL } from './constants'
import { renderRstestConfigTemplate, RSTEST_SHIMS_CONTENT } from './templates'
import { isConfigAlreadySetup, updateConfigFile } from './update-rstest-file'

const CONFIG_EXTENSIONS = [
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.cts',
  '.mts',
  '.cjs',
  '.mjs',
]

export interface PostinstallOptions {
  packageManager?: PackageManagerName
  configDir: string
  logger?: typeof nodeLogger
  yes?: boolean
  skipInstall?: boolean
  skipDependencyManagement?: boolean
}

export const getTemplateConfigDir = (
  configFilePath: string,
  configDir: string,
): string => relative(dirname(configFilePath), configDir)

function findFileUp(
  basename: string,
  startDir: string,
  stopDir: string,
  extensions = CONFIG_EXTENSIONS,
): string | undefined {
  let current = resolve(startDir)
  const boundary = resolve(stopDir)

  while (true) {
    for (const ext of extensions) {
      const candidate = join(current, `${basename}${ext}`)
      if (existsSync(candidate)) {
        return candidate
      }
    }
    if (current === boundary) {
      return undefined
    }
    const parent = dirname(current)
    if (parent === current) {
      return undefined
    }
    current = parent
  }
}

function isRsbuildPackageName(name: string): boolean {
  const pkgName = extractFrameworkPackageName(name)
  const knownFramework = frameworkPackages[pkgName]
  if (knownFramework) {
    return frameworkToBuilder[knownFramework] === SupportedBuilder.RSBUILD
  }
  return (
    pkgName === 'storybook-builder-rsbuild' ||
    /^storybook-.+-rsbuild$/.test(pkgName) ||
    /(?:^|[\\/])builder-rsbuild$/.test(name)
  )
}

export function isCompatibleRstestVersion(version: string): boolean {
  const trimmed = version.trim()
  if (!trimmed) {
    return false
  }
  const lower = trimmed.toLowerCase()
  if (
    lower.startsWith('workspace:') ||
    lower.startsWith('file:') ||
    lower.startsWith('link:') ||
    lower.startsWith('portal:') ||
    lower.startsWith('catalog:')
  ) {
    return true
  }

  let start = 0
  while (start < trimmed.length && '^~>=vV \t'.includes(trimmed[start])) {
    start++
  }

  let end = start
  while (
    end < trimmed.length &&
    trimmed[end] !== ' ' &&
    trimmed[end] !== '\t'
  ) {
    end++
  }

  const [coreAndPrerelease] = trimmed.slice(start, end).split('+')
  const dashIndex = coreAndPrerelease.indexOf('-')
  const core =
    dashIndex === -1 ? coreAndPrerelease : coreAndPrerelease.slice(0, dashIndex)
  const hasPrerelease =
    dashIndex !== -1 && dashIndex < coreAndPrerelease.length - 1

  const parts = core.split('.')
  if (parts.length !== 3 || parts.some((part) => !/^\d+$/.test(part))) {
    return false
  }
  const major = Number(parts[0])
  if (major !== 1) {
    return major > 1
  }
  return Number(parts[1]) > 0 || Number(parts[2]) > 0 || !hasPrerelease
}

async function hasRsbuildStorybookInfo(configDir: string): Promise<boolean> {
  try {
    const info = await getStorybookInfo(configDir, dirname(configDir), {
      skipCache: true,
    })
    return (
      info.builder === SupportedBuilder.RSBUILD ||
      (typeof info.builderPackage === 'string' &&
        isRsbuildPackageName(info.builderPackage)) ||
      (typeof info.frameworkPackage === 'string' &&
        isRsbuildPackageName(info.frameworkPackage))
    )
  } catch {
    return false
  }
}

async function checkStorybookBuilderCompatibility(
  configDir: string,
): Promise<string | undefined> {
  const mainConfigPath = findConfigFile('main', configDir)
  if (!mainConfigPath) {
    return `Could not find a Storybook main config in "${configDir}". ${ADDON_NAME} requires an Rsbuild-based Storybook configuration.`
  }

  let builderName: string | undefined
  let frameworkName: string | undefined
  try {
    const mainConfig = await readConfig(mainConfigPath)
    builderName = mainConfig.getNameFromPath(['core', 'builder'])
    frameworkName = mainConfig.getNameFromPath(['framework'])
  } catch {
    // Fall back to getStorybookInfo below when static parsing fails.
  }

  if (builderName) {
    return isRsbuildPackageName(builderName)
      ? undefined
      : `${ADDON_NAME} requires "storybook-builder-rsbuild", but detected builder "${builderName}".`
  }

  if (frameworkName) {
    if (
      isRsbuildPackageName(frameworkName) ||
      (await hasRsbuildStorybookInfo(configDir))
    ) {
      return undefined
    }
    return `${ADDON_NAME} requires an Rsbuild-based Storybook framework or "storybook-builder-rsbuild", but detected framework "${frameworkName}".`
  }

  if (await hasRsbuildStorybookInfo(configDir)) {
    return undefined
  }
  return `${ADDON_NAME} requires an Rsbuild-based Storybook setup ("storybook-builder-rsbuild"), but none was detected in "${mainConfigPath}".`
}

export async function validateCompatibility({
  configDir,
  packageManager,
}: {
  configDir: string
  packageManager: JsPackageManager
}): Promise<{ compatible: boolean; reasons: string[] }> {
  const reasons: string[] = []
  const builderReason = await checkStorybookBuilderCompatibility(configDir)
  if (builderReason) {
    reasons.push(builderReason)
  }

  const allDeps =
    typeof packageManager.getAllDependencies === 'function'
      ? packageManager.getAllDependencies()
      : {}

  for (const pkg of ['@rstest/core', '@rstest/browser'] as const) {
    const version =
      (await packageManager.getInstalledVersion(pkg)) ?? allDeps[pkg]
    if (version && !isCompatibleRstestVersion(version)) {
      reasons.push(
        `${pkg}@${version} is not supported; ${ADDON_NAME} requires ${pkg} >= 1.0.0.`,
      )
    }
  }

  return { compatible: reasons.length === 0, reasons }
}

export async function collectMissingDependencies(
  packageManager: JsPackageManager,
): Promise<{ dependencies: string[]; needsCoverageProvider: boolean }> {
  const required = ['@rstest/core', '@rstest/browser', 'playwright']
  const dependencies: string[] = []

  for (const pkg of required) {
    const installed = await packageManager.getInstalledVersion(pkg)
    if (!installed) {
      dependencies.push(pkg === 'playwright' ? 'playwright' : `${pkg}@^1.0.0`)
    }
  }

  const v8Version = await packageManager.getInstalledVersion(
    '@rstest/coverage-v8',
  )
  const istanbulVersion = await packageManager.getInstalledVersion(
    '@rstest/coverage-istanbul',
  )
  const needsCoverageProvider = !v8Version && !istanbulVersion
  if (needsCoverageProvider) {
    dependencies.push('@rstest/coverage-v8@^1.0.0')
  }

  return { dependencies, needsCoverageProvider }
}

export default async function postInstall(
  options: PostinstallOptions,
): Promise<void> {
  const logger = options.logger ?? nodeLogger
  const configDir = resolve(options.configDir)
  const packageManager = JsPackageManagerFactory.getPackageManager(
    {
      force: options.packageManager,
      configDir,
    },
    dirname(configDir),
  )
  const projectRoot = getProjectRoot()

  const compatibility = await validateCompatibility({
    configDir,
    packageManager,
  })
  if (!compatibility.compatible) {
    logger.error(dedent`
      Automated setup failed. The following incompatibilities prevent setup:
      ${compatibility.reasons.map((reason) => `• ${CLI_COLORS.error(reason)}`).join('\n')}

      See ${DOCUMENTATION_URL} for requirements and manual setup instructions.
    `)
    throw new Error(
      `${ADDON_NAME} setup failed:\n${compatibility.reasons.join('\n')}`,
    )
  }

  const allDeps = packageManager.getAllDependencies()

  if (!options.skipDependencyManagement) {
    const { dependencies, needsCoverageProvider } =
      await collectMissingDependencies(packageManager)

    if (needsCoverageProvider) {
      logger.step(
        'Adding "@rstest/coverage-v8" to enable coverage reporting with Rstest.',
      )
    }

    if (dependencies.length > 0) {
      logger.step('Adding dependencies to your package.json')
      logger.log(`  ${dependencies.join(', ')}`)
      await packageManager.addDependencies(
        { type: 'devDependencies', skipInstall: true },
        dependencies,
      )
    }

    const useWithDeps = os.platform() === 'darwin' || os.platform() === 'win32'

    if (!options.skipInstall) {
      await packageManager.installDependencies()
      const args = ['playwright', 'install', 'chromium']
      if (useWithDeps) {
        args.push('--with-deps')
      }
      await packageManager.runPackageCommand({
        args,
        useRemotePkg: false,
      })
    } else {
      const manualCommand = useWithDeps
        ? 'npx playwright install chromium --with-deps'
        : 'npx playwright install chromium'
      logger.warn(dedent`
        Playwright browser binaries installation skipped. Run manually later:
        ${CLI_COLORS.cta(manualCommand)}
      `)
    }
  }

  const fileExtension =
    allDeps.typescript ||
    findFileUp('tsconfig', configDir, projectRoot, [
      ...CONFIG_EXTENSIONS,
      '.json',
    ])
      ? 'ts'
      : 'js'

  const rstestConfigFile = findFileUp('rstest.config', configDir, projectRoot)
  const rstestShimFile = findFileUp('rstest.shims.d', configDir, projectRoot, [
    '.ts',
  ])
  const targetDir = rstestConfigFile
    ? dirname(rstestConfigFile)
    : dirname(configDir)

  if (fileExtension === 'ts' && !rstestShimFile) {
    await writeFile(join(targetDir, 'rstest.shims.d.ts'), RSTEST_SHIMS_CONTENT)
  }

  let updatedSuccessfully = true

  if (rstestConfigFile) {
    const configContent = await readFile(rstestConfigFile, 'utf8')
    const alreadyConfigured = isConfigAlreadySetup(
      rstestConfigFile,
      configContent,
    )

    if (alreadyConfigured) {
      logger.step(
        CLI_COLORS.success(
          'Rstest for Storybook is already configured. Skipping setup.',
        ),
      )
    } else {
      const templateCode = renderRstestConfigTemplate(
        getTemplateConfigDir(rstestConfigFile, configDir),
      )
      const editor = new SourceEditor(configContent, rstestConfigFile)
      const updated = updateConfigFile(templateCode, editor)

      if (updated) {
        logger.step('Updating your Rstest config file:')
        logger.log(`  ${rstestConfigFile}`)
        const formatted = await formatFileContent(
          rstestConfigFile,
          editor.toString(),
        )
        await writeFile(
          rstestConfigFile,
          restoreLineEndings(formatted, configContent),
        )
      } else {
        updatedSuccessfully = false
        logger.error(dedent`
          Unable to automatically update your existing Rstest config file:
          ${rstestConfigFile}

          Please complete the setup manually using the documentation:
          ${DOCUMENTATION_URL}
        `)
      }
    }
  } else {
    const newConfigFile = resolve(
      dirname(configDir),
      `rstest.config.${fileExtension}`,
    )
    const templateCode = renderRstestConfigTemplate(
      getTemplateConfigDir(newConfigFile, configDir),
    )

    logger.step('Creating an Rstest config file:')
    logger.log(`  ${newConfigFile}`)
    const formatted = await formatFileContent(newConfigFile, templateCode)
    await writeFile(newConfigFile, formatted)
  }

  const runCommand = rstestConfigFile
    ? 'npx rstest --project=storybook'
    : 'npx rstest'

  if (updatedSuccessfully) {
    logger.step(
      CLI_COLORS.success(`${ADDON_NAME} setup completed successfully`),
    )
    logger.log(dedent`
      ${ADDON_NAME} is now configured and ready to run your story tests.

      • Run tests with "${CLI_COLORS.cta(runCommand)}"
      • Documentation: ${DOCUMENTATION_URL}
    `)
  }
}
