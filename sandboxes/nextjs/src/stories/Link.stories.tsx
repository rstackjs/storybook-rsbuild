import Link, { useLinkStatus } from 'next/link'
import { useState } from 'react'
import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'
import { useLinkStatus as mockUseLinkStatus } from 'storybook-nextjs-rsbuild/link.mock'

const Component = () => {
  const [clickCount, setClickCount] = useState(0)

  return (
    <div>
      <div data-testid="link-click-count">clicks: {clickCount}</div>
      <ul>
        <li>
          <Link href="/">Normal Link</Link>
        </li>
        <li>
          <Link
            href={{
              pathname: '/with-url-object',
              query: { name: 'test' },
            }}
          >
            With URL Object
          </Link>
        </li>
        <li>
          <Link href="/replace-url" replace>
            Replace the URL instead of push
          </Link>
        </li>
        <li>
          <Link href="/#hashid" scroll={false}>
            Disables scrolling to the top
          </Link>
        </li>
        <li>
          <Link href="/no-prefetch" prefetch={false}>
            No Prefetching
          </Link>
        </li>
        <li>
          <Link style={{ color: 'red' }} href="/with-style">
            With style
          </Link>
        </li>
        <li>
          <Link
            href="/about"
            data-testid="about-link"
            onClick={() => setClickCount((c) => c + 1)}
          >
            About Link
          </Link>
        </li>
        <li>
          <Link href="/posts/1" as="/pretty/1" data-testid="as-link">
            With As Prop
          </Link>
        </li>
        <li>
          <Link href="/legacy-target" legacyBehavior passHref>
            <a
              data-testid="legacy-link"
              onClick={() => setClickCount((c) => c + 1)}
            >
              Legacy Behavior Link
            </a>
          </Link>
        </li>
      </ul>
    </div>
  )
}

function LinkStatusProbe() {
  const { pending } = useLinkStatus()
  return <div data-testid="link-status">{pending ? 'Pending' : 'Idle'}</div>
}

const meta = {
  component: Component,
} satisfies Meta<typeof Component>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const InAppDir: Story = {
  parameters: {
    nextjs: {
      appDirectory: true,
    },
  },
}

export const DefaultLinkStatus: Story = {
  render: () => <LinkStatusProbe />,
  parameters: {
    nextjs: {
      appDirectory: true,
    },
  },
}

export const PendingLinkStatus: Story = {
  render: () => <LinkStatusProbe />,
  parameters: {
    nextjs: {
      appDirectory: true,
    },
  },
  beforeEach() {
    mockUseLinkStatus.mockReturnValue({ pending: true })
  },
}
