// Port: @storybook/nextjs-vite/src/routing/decorator.tsx
import * as React from 'react'
import type { Addon_StoryContext } from 'storybook/internal/types'
import { RedirectBoundary } from '../next-internals'
import { AppRouterProvider } from './app-router-provider'
import { PageRouterProvider } from './page-router-provider'
import type { NextAppDirectory, RouteParams } from './types'

const defaultRouterParams: RouteParams = {
  pathname: '/',
  query: {},
}

export const RouterDecorator = (
  Story: React.FC,
  { parameters }: Addon_StoryContext,
): React.ReactNode => {
  const nextjs = parameters.nextjs
  const nextAppDirectory =
    (nextjs?.appDirectory as NextAppDirectory | undefined) ?? false

  if (nextAppDirectory) {
    const routerFallback: Partial<RouteParams> = {}
    if (nextjs?.router?.pathname !== undefined) {
      routerFallback.pathname = nextjs.router.pathname
    }
    if (nextjs?.router?.query !== undefined) {
      routerFallback.query = nextjs.router.query
    }

    return (
      <AppRouterProvider
        routeParams={{
          ...defaultRouterParams,
          ...routerFallback,
          ...nextjs?.navigation,
        }}
      >
        <RedirectBoundary>
          <Story />
        </RedirectBoundary>
      </AppRouterProvider>
    )
  }

  if (process.env.NODE_ENV !== 'production' && nextjs?.navigation) {
    console.warn(
      '[storybook-nextjs-rsbuild] `parameters.nextjs.navigation` is configured ' +
        'without `parameters.nextjs.appDirectory: true`. Set `appDirectory: true` ' +
        'in your story or `.storybook/preview.ts` to mount App Router (`next/navigation`).',
    )
  }

  return (
    <PageRouterProvider>
      <Story />
    </PageRouterProvider>
  )
}
