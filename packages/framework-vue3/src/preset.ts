import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'pathe'
import { getProjectRoot } from 'storybook/internal/common'
import { once } from 'storybook/internal/node-logger'
import type { PresetProperty } from 'storybook/internal/types'
import { resolveDocgenContext } from './docgen/options'
import type { FrameworkOptions } from './types'

export { rsbuildFinal } from './framework-preset-vue3'

export const core: PresetProperty<'core'> = async (config, options) => {
  const frameworkOptions = await options.presets.apply<FrameworkOptions | null>(
    'frameworkOptions',
  )

  return {
    ...config,
    builder: {
      name: fileURLToPath(import.meta.resolve('storybook-builder-rsbuild')),
      options: frameworkOptions?.builder || {},
    },
    renderer: fileURLToPath(import.meta.resolve('@storybook/vue3/preset')),
  }
}

// https://github.com/storybookjs/storybook/blob/87d686c54e072b4d698ff212d6c760796d93383f/code/frameworks/vue3-vite/src/preset.ts#L35-L48
export const typescript: PresetProperty<'typescript'> = async (
  config,
  options,
) => {
  const nextConfig = {
    ...config,
    // Intentional divergence: generic ts-checker skips .vue SFCs; upstream Vue3 Vite has no SFC check.
    // Users can set typescript.skipCompiler=false and
    // typescript.checkOptions.tsCheckerOptions.typescript.typescriptPath='@esctn/vue-tsc-api' in main.ts.
    // https://github.com/storybookjs/storybook/blob/87d686c54e072b4d698ff212d6c760796d93383f/code/frameworks/vue3-vite/src/preset.ts
    skipCompiler: true,
  }
  const { docgen, docgenServerActive } = await resolveDocgenContext(options)
  if (
    !docgenServerActive ||
    config?.docgenTsconfig ||
    !docgen ||
    !docgen.tsconfig
  ) {
    return nextConfig
  }
  const docgenTsconfig = join(getProjectRoot(), docgen.tsconfig)
  if (!existsSync(docgenTsconfig)) {
    once.warn(
      `Server-side docgen ignores \`framework.options.docgen.tsconfig\`: ${docgenTsconfig} does not exist. Fix the path, relative to the project root, or remove it.`,
    )
    return nextConfig
  }
  return { ...nextConfig, docgenTsconfig }
}
