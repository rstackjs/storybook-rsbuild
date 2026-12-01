import type {
  RsbuildPluginAPI,
  TransformDescriptor,
  TransformHandler,
} from '@rsbuild/core'
import { experimental_vueDocgenEngine } from '@storybook/vue3/preset'
import { join, relative, resolve } from 'node:path'
import { describe, expect, it, rs } from 'rstack/test'
import type { DocGenOptions } from 'vue-docgen-api'
import type { VueDocgenEngine } from '../../src/plugins/vue-component-meta'
import { vueDocgen } from '../../src/plugins/vue-docgen'

const fixtures = join(import.meta.dirname, '__fixtures__')

// Main module emitted by rspack-vue-loader for a <script setup> SFC.
const compiledSfc = `import script from "./Button.vue?vue&type=script&setup=true&lang.ts"
export * from "./Button.vue?vue&type=script&setup=true&lang.ts"
const __exports__ = script;
export default __exports__`

const setupPlugin = async (
  engine: VueDocgenEngine,
  options?: {
    vueDocgenOptions?: DocGenOptions
    rspackAlias?: Record<string, string | false | (string | false)[]>
  },
) => {
  const plugin = await vueDocgen(engine, options?.vueDocgenOptions)
  let descriptor: TransformDescriptor | undefined
  let transform: TransformHandler | undefined
  let modifyHandler:
    ((config: { resolve?: { alias?: unknown } }) => void) | undefined

  await plugin.setup({
    modifyRspackConfig: (
      arg:
        | ((config: { resolve?: { alias?: unknown } }) => void)
        | { handler: (config: { resolve?: { alias?: unknown } }) => void },
    ) => {
      modifyHandler = typeof arg === 'function' ? arg : arg.handler
    },
    transform: (desc: TransformDescriptor, handler: TransformHandler) => {
      descriptor = desc
      transform = handler
    },
  } as unknown as RsbuildPluginAPI)

  if (options?.rspackAlias) {
    modifyHandler?.({ resolve: { alias: options.rspackAlias } })
  }

  return { descriptor: descriptor!, transform: transform! }
}

describe('vueDocgen', () => {
  it('names the component file relative to the working directory', async () => {
    const engine = {
      vueDocgenApi: async () => ({
        parse: async (id: string) => ({
          displayName: 'Button',
          sourceFiles: [id],
        }),
      }),
    } as unknown as VueDocgenEngine

    const { descriptor, transform } = await setupPlugin(engine)

    expect(descriptor).toEqual({
      test: /\.vue$/,
      resourceQuery: { not: /./ },
      order: 'post',
    })

    const code = (await transform({
      code: compiledSfc,
      resourcePath: resolve('src/Button.vue'),
    } as Parameters<TransformHandler>[0])) as string

    expect(code).toContain('__exports__.__docgenInfo = Object.assign(')
    expect(code).toContain('"sourceFiles":["src/Button.vue"]')
  })

  it('attaches __docgenInfo to _sfc_main when compiled by unplugin-vue', async () => {
    const engine = {
      vueDocgenApi: async () => ({
        parse: async (id: string) => ({
          displayName: 'Button',
          sourceFiles: [id],
        }),
      }),
    } as unknown as VueDocgenEngine

    const { transform } = await setupPlugin(engine)

    const code = (await transform({
      code: 'const _sfc_main = {}; export default _sfc_main;',
      resourcePath: resolve('src/Button.vue'),
    } as Parameters<TransformHandler>[0])) as string

    expect(code).toContain('_sfc_main.__docgenInfo = Object.assign(')
    expect(code).toContain('"sourceFiles":["src/Button.vue"]')
  })

  it('forwards Rspack string aliases and vueDocgenOptions into parse', async () => {
    const parse = rs.fn(async (id: string) => ({
      displayName: 'Button',
      sourceFiles: [id],
    }))
    const engine = {
      vueDocgenApi: async () => ({ parse }),
    } as unknown as VueDocgenEngine

    const { transform } = await setupPlugin(engine, {
      rspackAlias: {
        '@': '/workspace/src',
        ignored: false,
        multi: ['/a', false, '/b'],
      },
      vueDocgenOptions: {
        jsx: true,
      },
    })

    const id = resolve('src/Button.vue')
    await transform({
      code: compiledSfc,
      resourcePath: id,
    } as Parameters<TransformHandler>[0])

    expect(parse).toHaveBeenCalledWith(id, {
      alias: {
        '@': '/workspace/src',
        multi: ['/a', '/b'],
      },
      jsx: true,
    })
  })

  it('attaches vue-docgen-api docgen with relative sourceFiles to a real SFC', async () => {
    const { transform } = await setupPlugin(
      await experimental_vueDocgenEngine(),
    )
    const componentPath = join(fixtures, 'Button.vue')

    const code = (await transform({
      code: compiledSfc,
      resourcePath: componentPath,
    } as Parameters<TransformHandler>[0])) as string

    const [, json] = code.match(
      /__exports__\.__docgenInfo = Object\.assign\(\{[\s\S]*?\}, (\{[\s\S]*\})\);$/,
    )!
    const info = JSON.parse(json)

    expect(info.props.map((prop: { name: string }) => prop.name)).toEqual(
      expect.arrayContaining(['label', 'size']),
    )
    expect(info.events.map((event: { name: string }) => event.name)).toEqual([
      'click',
    ])
    expect(info.sourceFiles).toEqual([
      relative(process.cwd(), componentPath).replaceAll('\\', '/'),
    ])
  })
})
