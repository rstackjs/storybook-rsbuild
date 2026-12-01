// Port: @storybook/nextjs-vite/src/export-mocks/headers/index.ts
import * as originalHeaders from 'next/dist/server/request/headers.js'
import { fn } from 'storybook/test'
import { draftMode as originalDraftMode } from '../../next-internals'

// re-exports of the actual module
export * from 'next/dist/server/request/headers.js'

// mock utilities/overrides (as of Next v14.2.0)
export { cookies } from './cookies'
export { headers } from './headers'

// passthrough mocks - keep original implementation but allow for spying
const draftMode = fn(
  originalDraftMode ?? (originalHeaders as any).draftMode,
).mockName('draftMode')

export { draftMode }
