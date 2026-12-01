import localFont from 'next/font/local'
import type { Meta, StoryObj } from 'storybook-nextjs-rsbuild'

const testLocalFont = localFont({
  src: './assets/test-local-font.woff',
  weight: '400',
  style: 'normal',
  display: 'swap',
  variable: '--font-local-test',
})

// Regression target: `next/font/local` must emit the font binary via
// `storybook-nextjs-font-loader` and serve it with HTTP 200 (zero 404) in both
// `storybook dev` and static `build-storybook`.
function LocalFontProbe() {
  return (
    <div
      className={`${testLocalFont.className} ${testLocalFont.variable}`}
      style={testLocalFont.style}
      data-testid="local-font-probe"
    >
      <h2>AAA Local Font Preview</h2>
      <p data-testid="local-font-classname">{testLocalFont.className}</p>
      <p
        data-testid="local-font-var-probe"
        style={{ fontFamily: 'var(--font-local-test)' }}
      >
        AAA CSS Variable Local Font
      </p>
    </div>
  )
}

const meta = {
  component: LocalFontProbe,
} satisfies Meta<typeof LocalFontProbe>

export default meta

type Story = StoryObj<typeof meta>

export const Default: Story = {}
