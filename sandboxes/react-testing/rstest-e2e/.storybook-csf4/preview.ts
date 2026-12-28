import addonRstest from 'storybook-addon-rstest'
import { definePreview } from 'storybook-react-rsbuild'

export default definePreview({
  addons: [addonRstest()],
  parameters: {
    csf4PreviewLoaded: true,
  },
})
