// Port: @storybook/nextjs-vite/src/export-mocks/headers/index.ts

// re-exports of the actual module
export * from 'next/dist/server/request/headers.js'

// mock utilities/overrides (as of Next v14.2.0)
export { cookies } from './cookies'
export { draftMode } from './draft-mode'
export { headers } from './headers'
