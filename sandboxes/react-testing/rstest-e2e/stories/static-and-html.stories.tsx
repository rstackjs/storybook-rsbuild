import type { Meta, StoryObj } from '@storybook/react'
import { expect } from 'storybook/test'
import { Button } from '../../src/stories/Button'

const meta = {
  title: 'E2E/StaticAndHtml',
  component: Button,
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const StaticDirsFetch: Story = {
  args: {
    label: 'Static Asset Check',
  },
  play: async () => {
    const jsonRes = await fetch('/static-asset.json')
    expect(jsonRes.ok).toBe(true)
    expect(await jsonRes.json()).toEqual({
      source: 'rstest-e2e-static-dir',
      ok: true,
    })

    const svgRes = await fetch('/rsbuild-logo.svg')
    expect(svgRes.ok).toBe(true)
    expect(await svgRes.text()).toContain('<svg')
  },
}

export const PreviewHeadBodyAndFrameworkOptions: Story = {
  args: {
    label: 'HTML Injection Check',
  },
  play: async () => {
    expect(
      (window as { FRAMEWORK_OPTIONS?: unknown }).FRAMEWORK_OPTIONS,
    ).toBeDefined()
    const headMeta = document.head.querySelector(
      'meta[name="rstest-preview-head"]',
    )
    expect(headMeta?.getAttribute('content')).toBe('injected-head')
    expect(document.getElementById('rstest-preview-body')?.textContent).toBe(
      'injected-body',
    )
  },
}
