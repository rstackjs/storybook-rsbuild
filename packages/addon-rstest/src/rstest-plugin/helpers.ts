import { normalizeStories } from 'storybook/internal/common'
import type { StoriesEntry } from 'storybook/internal/types'

const MOCKER_RUNTIME_SCRIPT_RE =
  /<script\b[^>]*\bsrc=(["'])([^"']*mocker-runtime-injected\.js)\1[^>]*><\/script>/i

function serializeForInlineScript(value: unknown): string {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029')
}

export function injectPreviewHtml(
  html: string,
  {
    frameworkOptions,
    previewHead,
    previewBody,
  }: {
    frameworkOptions: unknown
    previewHead?: string
    previewBody?: string
  },
): string {
  const headInjection = `<script>window.FRAMEWORK_OPTIONS = ${serializeForInlineScript(frameworkOptions ?? {})};</script>${previewHead ?? ''}`
  let injected = html.replace(/<\/head>/i, `${headInjection}</head>`)

  if (previewBody) {
    injected = injected.replace(
      /<body\b[^>]*>/i,
      (match) => `${match}${previewBody}`,
    )
  }

  // `RspackInjectMockerRuntimePlugin` injects `mocker-runtime-injected.js` via HtmlRspackPlugin
  // as a classic deferred script, but the runtime uses ESM syntax and must load as `type="module"`.
  return injected.replace(
    MOCKER_RUNTIME_SCRIPT_RE,
    (_match, _quote, src: string) => {
      const normalizedSrc =
        src.startsWith('/') || /^(?:https?:)?\/\//.test(src) ? src : `/${src}`
      return `<script type="module" src="${normalizedSrc}"></script>`
    },
  )
}

export function computeIncludeStories(
  stories: StoriesEntry[],
  configDir: string,
  rootDir: string,
): string[] {
  if (stories.length === 0) {
    return []
  }
  return normalizeStories(stories, {
    configDir,
    workingDir: rootDir,
  }).map(({ directory, files }) => {
    const normalizedDir = directory.replaceAll('\\', '/').replace(/^\.\//, '')
    const normalizedFiles = files.replaceAll('\\', '/').replace(/^\.\//, '')
    return normalizedDir === '.' || normalizedDir === ''
      ? normalizedFiles
      : `${normalizedDir}/${normalizedFiles}`
  })
}

export function createGlobalSetupDataUrl({
  globalSetupPath,
  storybookScript,
  storybookUrl,
}: {
  globalSetupPath: string
  storybookScript: string
  storybookUrl: string
}): string {
  const source = [
    `import { createStorybookGlobalSetup } from ${JSON.stringify(globalSetupPath)};`,
    `export const { setup, teardown } = createStorybookGlobalSetup(${JSON.stringify({ storybookScript, storybookUrl })});`,
  ].join('\n')
  return `data:text/javascript;base64,${Buffer.from(source, 'utf8').toString('base64')}`
}
