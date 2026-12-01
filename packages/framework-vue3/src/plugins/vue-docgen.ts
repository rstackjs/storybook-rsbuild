// Ported from https://github.com/storybookjs/storybook/blob/v11.0.0-rc.3/code/frameworks/vue3-vite/src/plugins/vue-docgen.ts
import type { RsbuildPlugin } from '@rsbuild/core'
import { relative } from 'node:path'
import { parseLocalBindings } from 'storybook/internal/oxc-parser'
import type { DocGenOptions } from 'vue-docgen-api'
import type { VueDocgenEngine } from './vue-component-meta'

const PLUGIN_NAME = 'storybook:vue-docgen-plugin'

const toProjectRelativePath = (file: string): string =>
  relative(process.cwd(), file).replaceAll('\\', '/')

const extractStringAliases = (
  alias: unknown,
): Record<string, string | string[]> | undefined => {
  if (!alias || typeof alias !== 'object' || Array.isArray(alias)) {
    return undefined
  }

  const result: Record<string, string | string[]> = {}
  for (const [key, value] of Object.entries(alias)) {
    if (typeof value === 'string') {
      result[key] = value
    } else if (Array.isArray(value)) {
      const paths = value.filter(
        (entry): entry is string => typeof entry === 'string',
      )
      if (paths.length > 0) {
        result[key] = paths
      }
    }
  }

  return Object.keys(result).length > 0 ? result : undefined
}

export async function vueDocgen(
  engine: VueDocgenEngine,
  vueDocgenOptions?: DocGenOptions,
): Promise<RsbuildPlugin> {
  const { parse } = await engine.vueDocgenApi()
  let resolvedAlias: Record<string, string | string[]> | undefined

  return {
    name: PLUGIN_NAME,
    setup(api) {
      // Intentional divergence: forward Rspack resolve.alias and legacy addon-docs
      // vueDocgenOptions into vue-docgen-api (see framework-preset-vue3.ts).
      api.modifyRspackConfig({
        order: 'post',
        handler: (config) => {
          resolvedAlias = extractStringAliases(config.resolve?.alias)
        },
      })

      api.transform(
        {
          test: /\.vue$/,
          // skip rspack-vue-loader's `?vue&type=script` sub-requests of the same .vue file
          resourceQuery: { not: /./ },
          order: 'post',
        },
        async ({ code: src, resourcePath: id }) => {
          const parseOptions: DocGenOptions | undefined =
            resolvedAlias || vueDocgenOptions
              ? {
                  ...(resolvedAlias ? { alias: resolvedAlias } : {}),
                  ...vueDocgenOptions,
                }
              : undefined

          const metaData = parseOptions
            ? await parse(id, parseOptions)
            : await parse(id)

          // A compiled SFC binds its default export as `__exports__` (rspack-vue-loader) or
          // `_sfc_main` (unplugin-vue).
          const localBindings = await parseLocalBindings(id, src)
          const name = ['__exports__', '_sfc_main'].find((binding) =>
            localBindings.has(binding),
          )

          if (!name) {
            return src
          }

          const serialized = JSON.stringify({
            ...metaData,
            sourceFiles: metaData.sourceFiles?.map(toProjectRelativePath),
          })

          // Append-only, so returning the code keeps the incoming source map exact.
          return `${src}\n;${name}.__docgenInfo = Object.assign({
        displayName: ${name}.name ?? ${name}.__name
      }, ${serialized});`
        },
      )
    },
  }
}
