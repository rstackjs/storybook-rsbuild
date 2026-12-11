import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, rs } from 'rstack/test'

// Rstest wraps external CJS modules in `vm.SyntheticModule` by eagerly reading
// every `Object.getOwnPropertyNames(mod)` key. `next/dist/client/router.js`
// defines getters (`pathname`, `query`, ...) that throw `No router instance
// found` while `.router` is null. Prime `.router` before importing modules
// that load `router.mock`.
const cjsRequire = createRequire(import.meta.url)

let setProjectAnnotations: typeof import('../src/index').setProjectAnnotations
let composeStory: typeof import('../src/index').composeStory
let composeStories: typeof import('../src/index').composeStories
let nextPreview: typeof import('../src/preview')
let createRouter: typeof import('../src/export-mocks/router/index').createRouter

beforeAll(async () => {
  const nextSingletonRouter = cjsRequire('next/dist/client/router.js')
  if (!nextSingletonRouter.router) {
    nextSingletonRouter.router = {}
  }

  // @ts-ignore generated at build time
  const routerMock = await import('storybook-nextjs-rsbuild/router.mock')
  createRouter = routerMock.createRouter

  const indexMod = await import('../src/index')
  setProjectAnnotations = indexMod.setProjectAnnotations
  composeStory = indexMod.composeStory
  composeStories = indexMod.composeStories

  nextPreview = await import('../src/preview')
})

function renderWithoutOutdatedJsxWarn(
  element: ReturnType<typeof createElement>,
) {
  const warnSpy = rs.spyOn(console, 'warn').mockImplementation((message) => {
    if (String(message).includes('outdated JSX transform')) {
      return
    }
    throw new Error(`Unexpected console.warn: ${String(message)}`)
  })
  try {
    return renderToStaticMarkup(element)
  } finally {
    warnSpy.mockRestore()
  }
}

describe('portable-stories', () => {
  it('includes Next.js preview decorators, loaders, and parameters in setProjectAnnotations', () => {
    const normalized = setProjectAnnotations([])

    expect(normalized.decorators).toEqual(
      expect.arrayContaining(nextPreview.decorators),
    )
    expect(normalized.loaders).toEqual(
      expect.arrayContaining([nextPreview.loaders]),
    )
    expect(normalized.parameters?.docs?.source?.excludeDecorators).toBe(true)
  })

  it('composes single and module stories with Next.js preview annotations applied', () => {
    createRouter({ pathname: '/portable' })

    function Greeting({ label }: { label: string }) {
      return createElement('span', null, label)
    }

    const meta = {
      title: 'Test/Greeting',
      component: Greeting,
    }
    const Hello = {
      args: { label: 'Hello Next.js' },
    }

    const ComposedSingle = composeStory(Hello, meta)
    expect(ComposedSingle.parameters?.docs?.source?.excludeDecorators).toBe(
      true,
    )
    expect(
      renderWithoutOutdatedJsxWarn(createElement(ComposedSingle)),
    ).toContain('Hello Next.js')

    const { Hello: ComposedFromModule } = composeStories({
      default: meta,
      Hello,
    })
    expect(ComposedFromModule.parameters?.docs?.source?.excludeDecorators).toBe(
      true,
    )
    expect(
      renderWithoutOutdatedJsxWarn(createElement(ComposedFromModule)),
    ).toContain('Hello Next.js')
  })
})
