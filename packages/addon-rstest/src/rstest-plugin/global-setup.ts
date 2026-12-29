import { type ChildProcess, spawn } from 'node:child_process'
import { logger } from 'storybook/internal/node-logger'
import treeKill from 'tree-kill'

export interface StorybookGlobalSetupOptions {
  storybookScript?: string
  storybookUrl?: string
}

const STARTED_URLS_ENV_KEY = '__STORYBOOK_STARTED_URLS__'

const normalizeStorybookUrl = (url: string): string => {
  let end = url.length
  while (end > 0 && url.charCodeAt(end - 1) === 47) {
    end--
  }
  return end === url.length ? url : url.slice(0, end)
}

const readStartedUrls = (): string[] => {
  const raw = process.env[STARTED_URLS_ENV_KEY]
  return raw ? raw.split('\n').filter(Boolean) : []
}

const markUrlStarted = (normalizedUrl: string): void => {
  const existing = readStartedUrls()
  if (!existing.includes(normalizedUrl)) {
    process.env[STARTED_URLS_ENV_KEY] = [...existing, normalizedUrl].join('\n')
  }
}

const checkStorybookRunning = async (
  normalizedUrl: string,
): Promise<boolean> => {
  try {
    const response = await fetch(`${normalizedUrl}/iframe.html`, {
      method: 'HEAD',
      signal: AbortSignal.timeout(5000),
    })
    return response.ok
  } catch (error) {
    logger.verbose(
      `Failed to reach Storybook at ${normalizedUrl}: ${error instanceof Error ? error.message : String(error)}`,
    )
    return false
  }
}

export function createStorybookGlobalSetup(
  options: StorybookGlobalSetupOptions = {},
): {
  setup: () => Promise<void>
  teardown: () => Promise<void>
} {
  let storybookProcess: ChildProcess | null = null

  const setup = async (): Promise<void> => {
    const storybookScript =
      options.storybookScript ?? process.env.__STORYBOOK_SCRIPT__
    const normalizedUrl = normalizeStorybookUrl(
      options.storybookUrl ||
        process.env.__STORYBOOK_URL__ ||
        'http://localhost:6006',
    )
    if (!storybookScript) {
      return
    }

    if (readStartedUrls().includes(normalizedUrl)) {
      logger.verbose(
        `Storybook startup already triggered for ${normalizedUrl} in another project`,
      )
      return
    }

    if (await checkStorybookRunning(normalizedUrl)) {
      logger.verbose('Storybook is already running')
      return
    }

    logger.verbose(`Starting Storybook with command: ${storybookScript}`)
    markUrlStarted(normalizedUrl)
    storybookProcess = spawn(storybookScript, {
      shell: true,
      stdio: process.env.DEBUG === 'storybook' ? 'pipe' : 'ignore',
      cwd: process.cwd(),
    })

    storybookProcess.on('error', (error) => {
      logger.verbose(`Failed to start Storybook: ${error.message}`)
    })
  }

  const teardown = async (): Promise<void> => {
    if (!storybookProcess?.pid) {
      return
    }
    const pid = storybookProcess.pid
    storybookProcess = null
    logger.verbose('Stopping Storybook process')
    await new Promise<void>((resolve, reject) => {
      treeKill(pid, 'SIGTERM', (error) => {
        if (error) {
          if (
            process.platform === 'win32' &&
            'code' in error &&
            error.code === 128
          ) {
            resolve()
            return
          }
          reject(error)
          return
        }
        resolve()
      })
    })
  }

  return { setup, teardown }
}
