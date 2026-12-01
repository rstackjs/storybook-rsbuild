// Port: @storybook/nextjs-vite/src/preview.tsx
import type { ReactRenderer } from '@storybook/react'
import type * as React from 'react'
import type {
  Addon_DecoratorFunction,
  LoaderFunction,
} from 'storybook/internal/types'
// @ts-ignore we must ignore types here as during compilation they are not generated yet
import { createNavigation } from 'storybook-nextjs-rsbuild/navigation.mock'
// @ts-ignore we must ignore types here as during compilation they are not generated yet
import { createRouter } from 'storybook-nextjs-rsbuild/router.mock'
import { HeadManagerDecorator } from './head-manager/decorator'
import { ImageDecorator } from './images/decorator'
import { isNextRouterError } from './next-internals'
import { RouterDecorator } from './routing/decorator'
import { StyledJsxDecorator } from './styled-jsx/decorator'

// Suppression list mirrors Next.js's own client-index error filter.
// https://github.com/vercel/next.js/blob/a74deb63e310df473583ab6f7c1783bc609ca236/packages/next/src/client/app-index.tsx#L15
const ASYNC_CLIENT_ERRORS = [
  'Only Server Components can be async at the moment.',
  'A component was suspended by an uncached promise.',
  'async/await is not yet supported in Client Components',
]

function addNextHeadCount() {
  if (
    typeof document !== 'undefined' &&
    !document.querySelector('meta[name="next-head-count"]')
  ) {
    const meta = document.createElement('meta')
    meta.name = 'next-head-count'
    meta.content = '0'
    document.head.appendChild(meta)
  }
}

function isAsyncClientComponentError(error: unknown): boolean {
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : undefined
  return (
    typeof message === 'string' &&
    ASYNC_CLIENT_ERRORS.some((m) => message.includes(m))
  )
}

function isSuppressedError(error: unknown): boolean {
  return isNextRouterError(error) || isAsyncClientComponentError(error)
}

addNextHeadCount()

if (!(globalThis as any).__SB_NEXT_PATCHED) {
  const origConsoleError = globalThis.console.error
  globalThis.console.error = (...args: unknown[]) => {
    if (!isSuppressedError(args[0])) {
      origConsoleError.apply(globalThis.console, args)
    }
  }

  if (typeof globalThis.addEventListener === 'function') {
    globalThis.addEventListener(
      'error',
      (ev: WindowEventMap['error']): void => {
        if (isSuppressedError(ev.error)) {
          ev.preventDefault()
        }
      },
    )
  }

  ;(globalThis as any).__SB_NEXT_PATCHED = true
}

const asDecorator = (
  decorator: (Story: React.FC, context?: any) => React.ReactNode,
) => decorator as unknown as Addon_DecoratorFunction<ReactRenderer>

export const decorators: Addon_DecoratorFunction<ReactRenderer>[] = [
  asDecorator(StyledJsxDecorator),
  asDecorator(ImageDecorator),
  asDecorator(RouterDecorator),
  asDecorator(HeadManagerDecorator),
]

export const loaders: LoaderFunction<ReactRenderer> = async ({
  globals,
  parameters,
}) => {
  const { router, navigation, appDirectory } = parameters.nextjs ?? {}
  if (appDirectory) {
    createNavigation(
      navigation || router ? { ...router, ...navigation } : undefined,
    )
  } else {
    createRouter({
      locale: globals.locale,
      ...(router as Record<string, unknown>),
    })
  }
}

export const parameters = {
  docs: {
    source: {
      excludeDecorators: true,
    },
  },
  react: {
    rootOptions: {
      onCaughtError(error: unknown) {
        if (isSuppressedError(error)) {
          return
        }
        console.error(error)
      },
    },
  },
}
