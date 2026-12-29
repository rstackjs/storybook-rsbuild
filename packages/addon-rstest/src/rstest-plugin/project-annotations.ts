import { isAbsolute, normalize, resolve } from 'pathe'
import { loadPreviewOrConfigFile } from 'storybook/internal/common'
import { isCsfFactoryPreview, readConfig } from 'storybook/internal/csf-tools'
import type { Presets, PreviewAnnotation } from 'storybook/internal/types'
import { dedent } from 'ts-dedent'

function processPreviewAnnotation(
  entry: PreviewAnnotation,
  projectRoot: string,
): string {
  if (typeof entry === 'object') {
    if (entry.bare != null && entry.absolute === '') {
      return entry.bare
    }
    return normalize(entry.absolute)
  }
  if (isAbsolute(entry)) {
    return normalize(entry)
  }
  return normalize(resolve(projectRoot, entry))
}

function hash(value: string): number {
  let acc = 5381
  for (let i = 0; i < value.length; i++) {
    acc = ((acc << 5) + acc + value.charCodeAt(i)) >>> 0
  }
  return acc
}

export function isAddonDocsPreviewEntry(entry: PreviewAnnotation): boolean {
  const target =
    typeof entry === 'string' ? entry : `${entry.bare ?? ''} ${entry.absolute}`
  return /addon-docs(?:[\\/]|$)/.test(target)
}

export async function generateProjectAnnotationsCode({
  presets,
  configDir,
  projectRoot,
  disableAddonDocs = true,
}: {
  presets: Presets
  configDir: string
  projectRoot: string
  disableAddonDocs?: boolean
}): Promise<string> {
  const previewOrConfigFile = loadPreviewOrConfigFile({ configDir })
  const previewConfig = previewOrConfigFile
    ? await readConfig(previewOrConfigFile)
    : undefined
  const isCsf4 = previewConfig ? isCsfFactoryPreview(previewConfig) : false

  const rawPreviewAnnotations = await presets.apply<PreviewAnnotation[]>(
    'previewAnnotations',
    [],
    { configDir } as any,
  )

  const previewAnnotations = disableAddonDocs
    ? rawPreviewAnnotations.filter((entry) => !isAddonDocsPreviewEntry(entry))
    : rawPreviewAnnotations

  const urls = [...previewAnnotations, previewOrConfigFile]
    .filter((item): item is PreviewAnnotation => item !== undefined)
    .map((item) => processPreviewAnnotation(item, projectRoot))

  const variables: string[] = []
  const imports: string[] = []

  for (const url of urls) {
    const variable = `preview_${hash(url)}`
    variables.push(variable)
    imports.push(`import * as ${variable} from ${JSON.stringify(url)};`)
  }

  if (isCsf4 && previewOrConfigFile && variables.length > 0) {
    const previewFileVariable = variables[variables.length - 1]
    const previewFileImport = imports[imports.length - 1]
    return dedent`
      ${previewFileImport}

      export function getProjectAnnotations() {
        return ${previewFileVariable}.default.composed;
      }
    `
  }

  // A definePreview re-exported from another module is only recognizable once it is loaded.
  // Inline the Preview tag check to avoid including the CSF factory in legacy preview bundles.
  const returnProjectAnnotations =
    previewOrConfigFile && variables.length > 0
      ? dedent`
          const preview = configs[${variables.length - 1}].default;
          return preview != null && typeof preview === 'object' && preview._tag === 'Preview'
            ? preview.composed
            : composeConfigs(configs);
        `
      : 'return composeConfigs(configs);'

  return dedent`
    import { composeConfigs } from 'storybook/preview-api';

    ${imports.join('\n')}

    export function getProjectAnnotations() {
      const configs = [${variables.join(', ')}];
      ${returnProjectAnnotations}
    }
  `
}
