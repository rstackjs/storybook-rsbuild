import { expect, fn, userEvent } from 'storybook/test'
import { Button } from '../../src/stories/Button'
import preview from '../.storybook-csf4/preview'

const meta = preview.meta({
  title: 'E2E/Csf4Button',
  component: Button,
  args: {
    onClick: fn(),
  },
})

export const Primary = meta.story({
  args: {
    primary: true,
    label: 'CSF4 Primary',
  },
})

Primary.test(
  'renders CSF4 label and preview param',
  async ({ canvas, parameters }) => {
    const btn = canvas.getByRole('button', { name: /CSF4 Primary/i })
    await expect(btn).toBeInTheDocument()
    expect(parameters.csf4PreviewLoaded).toBe(true)
  },
)

Primary.test('handles click interaction', async ({ canvas, args }) => {
  const btn = canvas.getByRole('button', { name: /CSF4 Primary/i })
  await userEvent.click(btn)
  expect(args.onClick).toHaveBeenCalledTimes(1)
})
