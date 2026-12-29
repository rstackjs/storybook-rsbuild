import { afterEach, beforeAll, beforeEach, rs } from '@rstest/core'
import { Channel, getChannel, setChannel } from 'storybook/internal/channels'
import { COMPONENT_TESTING_PANEL_ID } from '../constants'

declare const __STORYBOOK_FEATURES__: Record<string, unknown> | undefined
declare const __STORYBOOK_URL__: string | undefined

if (typeof __STORYBOOK_FEATURES__ !== 'undefined') {
  rs.stubGlobal('FEATURES', __STORYBOOK_FEATURES__)
  beforeEach(() => {
    rs.stubGlobal('FEATURES', __STORYBOOK_FEATURES__)
  })
}

let defaultChannel: Channel | null = null

export const initTransport = (): void => {
  const existing = getChannel()
  if (existing) {
    defaultChannel ??= existing as Channel
    return
  }

  const transport = { setHandler: rs.fn(), send: rs.fn() }
  const channel = new Channel({ transport })
  defaultChannel = channel
  setChannel(channel)
}

export const restoreDefaultChannel = (): void => {
  if (!defaultChannel) {
    initTransport()
    return
  }

  if (getChannel() !== defaultChannel) {
    setChannel(defaultChannel)
  }
}

export interface TaskErrorContext {
  task: {
    name?: string
    meta?: Record<string, unknown>
    result?: {
      status?: string
      errors?: Array<{ message: string }>
    }
  }
}

const trimTrailingSlashes = (value: string): string => {
  let end = value.length
  while (end > 0 && value.charCodeAt(end - 1) === 47) {
    end--
  }
  return end === value.length ? value : value.slice(0, end)
}

export const resolveStorybookUrl = (): string => {
  const raw =
    (typeof __STORYBOOK_URL__ !== 'undefined' && __STORYBOOK_URL__) ||
    (typeof process !== 'undefined' && process.env?.__STORYBOOK_URL__) ||
    'http://localhost:6006'
  return trimTrailingSlashes(raw)
}

export const modifyErrorMessage = (
  ctx: TaskErrorContext,
  storybookUrl = resolveStorybookUrl(),
): void => {
  const { task } = ctx
  const storyId = task.meta?.storyId
  if (
    task.result?.status === 'failed' &&
    typeof storyId === 'string' &&
    storyId.length > 0 &&
    task.result.errors?.[0]
  ) {
    const currentError = task.result.errors[0]
    const baseUrl = trimTrailingSlashes(storybookUrl)
    const storyUrl = `${baseUrl}/?path=/story/${storyId}&addonPanel=${COMPONENT_TESTING_PANEL_ID}`
    currentError.message = `\nClick to debug the error directly in Storybook: ${storyUrl}\n\n${currentError.message}`
  }
}

initTransport()

beforeAll(() => {
  const annotations = (
    globalThis as {
      globalProjectAnnotations?: { beforeAll?: () => unknown }
    }
  ).globalProjectAnnotations
  if (annotations?.beforeAll) {
    return annotations.beforeAll()
  }
})

afterEach((ctx) => {
  restoreDefaultChannel()
  modifyErrorMessage(ctx)
})
