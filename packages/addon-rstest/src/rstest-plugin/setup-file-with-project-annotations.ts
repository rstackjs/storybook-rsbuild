// @ts-expect-error - virtual module provided by storybook-addon-rstest
import { getProjectAnnotations } from '__storybook_project_annotations__'
import { setProjectAnnotations } from 'storybook/preview-api'

const g = globalThis as {
  __STORYBOOK_SET_PROJECT_ANNOTATIONS_CALLED__?: boolean
  __STORYBOOK_ADDON_VITEST_PROJECT_ANNOTATIONS_APPLIED__?: boolean
}

if (
  g.__STORYBOOK_SET_PROJECT_ANNOTATIONS_CALLED__ &&
  !g.__STORYBOOK_ADDON_VITEST_PROJECT_ANNOTATIONS_APPLIED__
) {
  throw new Error(
    'setProjectAnnotations() was called from a setup file, but storybook-addon-rstest already applies your .storybook/preview and addon preview annotations automatically. Remove the manual setProjectAnnotations() call from setup files used by the Storybook Rstest project.',
  )
}

g.__STORYBOOK_ADDON_VITEST_PROJECT_ANNOTATIONS_APPLIED__ = false

setProjectAnnotations(await getProjectAnnotations())

g.__STORYBOOK_ADDON_VITEST_PROJECT_ANNOTATIONS_APPLIED__ = true
