import type { RsbuildPluginAPI } from '@rsbuild/core'
import { describe, expect, it } from 'rstack/test'
import { preactPrefreshStoriesPlugin } from '../../src/plugins/preact-prefresh-stories'

type TapFn = (args: unknown[]) => unknown[]

const runChainHandler = (hasRefresh: boolean, refreshArgs: unknown[] = []) => {
  let handler: ((chain: unknown) => void) | undefined
  let order: string | undefined
  // setup only registers the hook synchronously; nothing is awaited.
  void preactPrefreshStoriesPlugin().setup({
    modifyBundlerChain: (hook: {
      handler: (chain: unknown) => void
      order: string
    }) => {
      handler = hook.handler
      order = hook.order
    },
  } as unknown as RsbuildPluginAPI)

  let tapped: unknown[] | undefined
  handler?.({
    plugins: { has: (name: string) => hasRefresh && name === 'preact-refresh' },
    plugin: () => ({
      tap: (fn: TapFn) => {
        tapped = fn(refreshArgs)
      },
    }),
  })
  return { order, tapped }
}

describe('preactPrefreshStoriesPlugin', () => {
  it('excludes story files from Prefresh while keeping node_modules excluded', () => {
    const { order, tapped } = runChainHandler(true, [{ preactPath: '/preact' }])
    const [options] = tapped as [
      { preactPath: string; exclude: { or: RegExp[] } },
    ]

    expect(order).toBe('post')
    expect(options.preactPath).toBe('/preact')
    const matches = (path: string) =>
      options.exclude.or.some((condition) => condition.test(path))
    expect(matches('/app/src/Button.stories.tsx')).toBe(true)
    expect(matches('/app/src/button.story.jsx')).toBe(true)
    expect(matches('/app/node_modules/lib/index.js')).toBe(true)
    expect(matches('/app/src/Button.tsx')).toBe(false)
  })

  it('keeps a user-provided exclude', () => {
    const userExclude = /generated/
    const { tapped } = runChainHandler(true, [{ exclude: userExclude }])
    const [options] = tapped as [{ exclude: { or: RegExp[] } }]

    expect(options.exclude.or).toContain(userExclude)
  })

  it('does nothing when Prefresh is not registered', () => {
    expect(runChainHandler(false).tapped).toBeUndefined()
  })
})
