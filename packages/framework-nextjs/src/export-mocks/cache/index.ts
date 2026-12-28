// Port: @storybook/nextjs-vite/src/export-mocks/cache/index.ts
import { fn } from 'storybook/test'

type Callback = (...args: any[]) => Promise<any>

// mock utilities/overrides (as of Next v14.2.0)
const revalidatePath = fn().mockName('next/cache::revalidatePath')
const revalidateTag = fn().mockName('next/cache::revalidateTag')
const updateTag = fn().mockName('next/cache::updateTag')
// Pass the passthrough implementation directly to `fn(...)` rather than
// `.mockImplementation(...)` so it survives Storybook's `restoreAllMocks()`.
const unstable_cache = fn((cb: Callback, ..._args: any[]) => cb).mockName(
  'next/cache::unstable_cache',
)
const unstable_noStore = fn().mockName('next/cache::unstable_noStore')
const refresh = fn().mockName('next/cache::refresh')

// mock utilities/overrides (as of Next v15.0.0)
const cacheLife = fn().mockName('next/cache::cacheLife')
const cacheTag = fn().mockName('next/cache::cacheTag')

// mock utilities/overrides (as of Next v16.3.0)
const resolvedIOPromise = Object.assign(Promise.resolve(undefined), {
  status: 'fulfilled' as const,
  value: undefined,
})
const io = fn(() => resolvedIOPromise).mockName('next/cache::io')

// mock utilities/overrides (as of Next v16.4.0)
const navigation = fn(async () => {}).mockName('next/cache::navigation')
const prefetch = fn(async () => {}).mockName('next/cache::prefetch')

const unstable_cacheLife = cacheLife
const unstable_cacheTag = cacheTag

const cacheExports = {
  unstable_cache,
  revalidateTag,
  revalidatePath,
  updateTag,
  refresh,
  io,
  navigation,
  prefetch,
  unstable_noStore,
  cacheLife,
  cacheTag,
  unstable_cacheLife,
  unstable_cacheTag,
}

export default cacheExports
export {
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
}
