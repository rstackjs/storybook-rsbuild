import type { Preview } from '@storybook/react'

const preview: Preview = {
  parameters: {
    previewAnnotationMarker: 'loaded-from-preview',
  },
  decorators: [
    (Story) => {
      document.documentElement.dataset.previewDecorator = 'applied'
      return Story()
    },
  ],
}

export default preview
