import {
  useRouter as useAppRouter,
  useParams,
  usePathname,
  useSearchParams,
} from 'next/navigation'
import { useRouter as usePagesRouter } from 'next/router'
import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'

function AppRouterIsolationProbe() {
  const router = useAppRouter()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const params = useParams()

  // Strict router isolation (Decision 3A): when `appDirectory: true`, Pages
  // Router's RouterContext must NOT be mounted, so `next/router` `useRouter()`
  // throws the standard Next.js unmounted error.
  let pagesRouterError = 'none'
  try {
    usePagesRouter()
  } catch (err) {
    pagesRouterError = err instanceof Error ? err.message : String(err)
  }

  return (
    <div data-testid="app-router-isolation">
      <div data-testid="app-pathname">{pathname}</div>
      <div data-testid="app-tags">{searchParams.getAll('tag').join(',')}</div>
      <div data-testid="app-param-id">{String(params.id ?? '')}</div>
      <div data-testid="app-bfcache-id">{router.bfcacheId}</div>
      <div data-testid="pages-router-error">{pagesRouterError}</div>
    </div>
  )
}

function PagesRouterIsolationProbe() {
  const pagesRouter = usePagesRouter()

  // Strict router isolation (Decision 3A): when `appDirectory` is false
  // (default), AppRouterContext must NOT be mounted, so `next/navigation`
  // `useRouter()` throws Next.js's invariant error.
  let appRouterError = 'none'
  try {
    useAppRouter()
  } catch (err) {
    appRouterError = err instanceof Error ? err.message : String(err)
  }

  return (
    <div data-testid="pages-router-isolation">
      <div data-testid="pages-pathname">{pagesRouter.pathname}</div>
      <div data-testid="pages-tab">{String(pagesRouter.query.tab ?? '')}</div>
      <div data-testid="app-router-error">{appRouterError}</div>
    </div>
  )
}

const meta = {
  title: 'Stories/RouterIsolation',
  component: AppRouterIsolationProbe,
} satisfies Meta<typeof AppRouterIsolationProbe>

export default meta

type Story = StoryObj<typeof meta>

export const AppRouter: Story = {
  parameters: {
    nextjs: {
      appDirectory: true,
      navigation: {
        pathname: '/products/42',
        query: { tag: ['a', 'b'] },
        segments: [['id', '42']],
      },
    },
  },
}

export const PagesRouter: Story = {
  render: () => <PagesRouterIsolationProbe />,
  parameters: {
    nextjs: {
      router: {
        pathname: '/legacy',
        query: { tab: 'info' },
      },
    },
  },
}
