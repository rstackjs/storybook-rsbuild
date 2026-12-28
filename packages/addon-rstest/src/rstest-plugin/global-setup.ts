import { type ChildProcess, spawn } from 'node:child_process'
import { logger } from 'storybook/internal/node-logger'
import treeKill from 'tree-kill'

declare const __STORYBOOK_SCRIPT__: string | undefined
declare const __STORYBOOK_URL__: string | undefined

let storybookProcess: ChildProcess | null = null

const checkStorybookRunning = async (
  storybookUrl: string,
): Promise<boolean> => {
  try {
    const response = await fetch(
      `${storybookUrl.replace(/\/+$/, '')}/iframe.html`,
      {
        method: 'HEAD',
        signal: AbortSignal.timeout(5000),
      },
    )
    return response.ok
  } catch (error) {
    logger.verbose(
      `Failed to reach Storybook at ${storybookUrl}: ${error instanceof Error ? error.message : String(error)}`,
    )
    return false
  }
}

export const setup = async (): Promise<void> => {
  const storybookScript =
    typeof __STORYBOOK_SCRIPT__ === 'string' && __STORYBOOK_SCRIPT__
      ? __STORYBOOK_SCRIPT__
      : process.env.__STORYBOOK_SCRIPT__
  const storybookUrl =
    typeof __STORYBOOK_URL__ === 'string' && __STORYBOOK_URL__
      ? __STORYBOOK_URL__
      : process.env.__STORYBOOK_URL__ || 'http://localhost:6006'
  if (!storybookScript) {
    return
  }

  if (await checkStorybookRunning(storybookUrl)) {
    logger.verbose('Storybook is already running')
    return
  }

  logger.verbose(`Starting Storybook with command: ${storybookScript}`)
  storybookProcess = spawn(storybookScript, {
    shell: true,
    stdio: process.env.DEBUG === 'storybook' ? 'pipe' : 'ignore',
    cwd: process.cwd(),
  })

  storybookProcess.on('error', (error) => {
    logger.verbose(`Failed to start Storybook: ${error.message}`)
  })
}

export const teardown = async (): Promise<void> => {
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
