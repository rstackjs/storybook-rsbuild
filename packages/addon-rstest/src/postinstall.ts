import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import { dirname, join, relative, resolve } from 'pathe'
import {
  formatFileContent,
  getProjectRoot,
  type JsPackageManager,
  JsPackageManagerFactory,
  type PackageManagerName,
} from 'storybook/internal/common'
import { restoreLineEndings, SourceEditor } from 'storybook/internal/csf-tools'
import {
  CLI_COLORS,
  logger as nodeLogger,
} from 'storybook/internal/node-logger'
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
  const packageManager = JsPackageManagerFactory.getPackageManager({
    force: options.packageManager,
  })
  const projectRoot = getProjectRoot()
  const configDir = resolve(options.configDir)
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
