import { fn, type Mock } from 'storybook/test'
import { createFulfilledAdapterPromise } from './thenable'

interface DraftModeMock {
  readonly isEnabled: boolean
  enable: Mock<() => void>
  disable: Mock<() => void>
}

function createDraftModeAdapter(): DraftModeMock {
  let isEnabled = false

  return {
    get isEnabled(): boolean {
      return isEnabled
    },
    enable: fn((): void => {
      isEnabled = true
    }).mockName('next/headers::draftMode().enable'),
    disable: fn((): void => {
      isEnabled = false
    }).mockName('next/headers::draftMode().disable'),
  }
}

let draftModeMock: DraftModeMock | undefined
let draftModePromise: (Promise<DraftModeMock> & DraftModeMock) | undefined

function resetDraftMode(): void {
  draftModeMock = createDraftModeAdapter()
  draftModePromise = createFulfilledAdapterPromise(draftModeMock)
}

export const draftMode = fn(() => {
  if (draftModePromise === undefined) {
    resetDraftMode()
  }
  return draftModePromise!
}).mockName('draftMode')

const originalRestore = draftMode.mockRestore.bind(draftMode)

// will be called automatically by the test loader
draftMode.mockRestore = () => {
  originalRestore()
  draftMode.mockName('draftMode')
  resetDraftMode()
  return draftMode
}
