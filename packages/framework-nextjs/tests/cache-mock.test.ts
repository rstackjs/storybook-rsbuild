import { describe, expect, it } from 'rstack/test'
import { restoreAllMocks } from 'storybook/test'
import cacheExports, {
  cacheLife,
  cacheTag,
  io,
  navigation,
  prefetch,
  refresh,
  revalidatePath,
  revalidateTag,
  unstable_cache,
  unstable_cacheLife,
  unstable_cacheTag,
  unstable_noStore,
  updateTag,
} from '../src/export-mocks/cache/index'

const EXPECTED_EXPORTS = [
  'unstable_cache',
  'revalidateTag',
  'revalidatePath',
  'updateTag',
  'refresh',
  'io',
  'navigation',
  'prefetch',
  'unstable_noStore',
  'cacheLife',
  'cacheTag',
  'unstable_cacheLife',
  'unstable_cacheTag',
] as const

describe('next/cache export mock', () => {
  it('exposes all 13 next/cache exports as named and default exports', () => {
    expect(Object.keys(cacheExports).sort()).toEqual(
      [...EXPECTED_EXPORTS].sort(),
    )

    expect(cacheExports.unstable_cache).toBe(unstable_cache)
    expect(cacheExports.revalidateTag).toBe(revalidateTag)
    expect(cacheExports.revalidatePath).toBe(revalidatePath)
    expect(cacheExports.updateTag).toBe(updateTag)
    expect(cacheExports.refresh).toBe(refresh)
    expect(cacheExports.io).toBe(io)
    expect(cacheExports.navigation).toBe(navigation)
    expect(cacheExports.prefetch).toBe(prefetch)
    expect(cacheExports.unstable_noStore).toBe(unstable_noStore)
    expect(cacheExports.cacheLife).toBe(cacheLife)
    expect(cacheExports.cacheTag).toBe(cacheTag)
    expect(cacheExports.unstable_cacheLife).toBe(unstable_cacheLife)
    expect(cacheExports.unstable_cacheTag).toBe(unstable_cacheTag)
    expect(unstable_cacheLife).toBe(cacheLife)
    expect(unstable_cacheTag).toBe(cacheTag)
  })

  it('passes through callback in unstable_cache and records calls', async () => {
    const wrapped = unstable_cache(async (x: number) => x * 2)
    expect(await wrapped(21)).toBe(42)
    expect(unstable_cache.getMockName()).toBe('next/cache::unstable_cache')
  })

  it('retains unstable_cache passthrough implementation after mockRestore() and restoreAllMocks()', async () => {
    const cb = async (x: number) => x * 3

    unstable_cache.mockRestore()
    const afterMockRestore = unstable_cache(cb, ['triple'], { revalidate: 60 })
    expect(afterMockRestore).toBe(cb)
    expect(await afterMockRestore(7)).toBe(21)

    restoreAllMocks()
    const afterRestoreAll = unstable_cache(cb, ['triple'])
    expect(afterRestoreAll).toBe(cb)
    expect(await afterRestoreAll(8)).toBe(24)
  })

  it('returns a pre-fulfilled thenable from io() and resolves navigation()/prefetch()', async () => {
    const ioPromise = io() as Promise<undefined> & {
      status: string
      value: undefined
    }
    expect(ioPromise.status).toBe('fulfilled')
    expect(ioPromise.value).toBeUndefined()
    expect(await ioPromise).toBeUndefined()
    expect(await navigation()).toBeUndefined()
    expect(await prefetch()).toBeUndefined()
  })

  it('assigns descriptive mock names to all cache spies', () => {
    expect(revalidatePath.getMockName()).toBe('next/cache::revalidatePath')
    expect(revalidateTag.getMockName()).toBe('next/cache::revalidateTag')
    expect(updateTag.getMockName()).toBe('next/cache::updateTag')
    expect(unstable_noStore.getMockName()).toBe('next/cache::unstable_noStore')
    expect(refresh.getMockName()).toBe('next/cache::refresh')
    expect(cacheLife.getMockName()).toBe('next/cache::cacheLife')
    expect(cacheTag.getMockName()).toBe('next/cache::cacheTag')
    expect(io.getMockName()).toBe('next/cache::io')
    expect(navigation.getMockName()).toBe('next/cache::navigation')
    expect(prefetch.getMockName()).toBe('next/cache::prefetch')
  })
})
