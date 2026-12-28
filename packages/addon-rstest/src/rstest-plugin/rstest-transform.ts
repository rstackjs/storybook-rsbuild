import { decode, encode } from '@jridgewell/sourcemap-codec'
import { normalize } from 'pathe'
import { getStoryTitle } from 'storybook/internal/common'
import {
  appendToList,
  type CsfSourceMap,
  type ESTreeNode,
  generateUid,
  loadCsf,
  locationOf,
  objectList,
  prependStatement,
  type SourceEditor,
  staticKey,
} from 'storybook/internal/csf-tools'
import { combineTags } from 'storybook/internal/csf/csf-utils'
import { logger } from 'storybook/internal/node-logger'
import type { StoriesEntry, Tag } from 'storybook/internal/types'
import { dedent } from 'ts-dedent'
import { ADDON_NAME } from '../constants'
import type { ResolvedTagsFilter } from './types'

const DOUBLE_SPACES = '  '
const DEFAULT_TEST_UTILS_PATH = `${ADDON_NAME}/internal/test-utils`

const q = (value: string) => JSON.stringify(value)

export const isValidTest = (
  storyTags: string[],
  tagsFilter: ResolvedTagsFilter,
): boolean => {
  if (
    tagsFilter.include.length > 0 &&
    !tagsFilter.include.some((tag) => storyTags.includes(tag))
  ) {
    return false
  }
  if (tagsFilter.exclude.some((tag) => storyTags.includes(tag))) {
    return false
  }
  return true
}

class GeneratedTail {
  lines: { text: string; target?: ESTreeNode }[] = []

  push(text: string, target?: ESTreeNode) {
    this.lines.push({ text, target })
  }
}

function printWithTail(
  editor: SourceEditor,
  tail: GeneratedTail,
  fileName: string,
): { code: string; map: CsfSourceMap } {
  const head = editor.edits.toString()
  const map = editor.generateMap({ source: fileName })
  const decoded = decode(map.mappings)
  const firstLine = head.split('\n').length
  const separator = head.endsWith('\n') ? '' : '\n'
  tail.lines.forEach(({ text, target }, index) => {
    const line = firstLine - (separator ? 0 : 1) + index
    while (decoded.length <= line) {
      decoded.push([])
    }
    if (target) {
      const { start } = locationOf(editor.code, target.start, target.start)
      decoded[line] = [
        [/^\s*/.exec(text)![0].length, 0, start.line - 1, start.column],
      ]
    }
  })
  map.mappings = encode(decoded)
  return {
    code: `${head}${separator}${tail.lines.map(({ text }) => text).join('\n')}\n`,
    map: map as CsfSourceMap,
  }
}

export async function rstestTransform({
  code,
  fileName,
  configDir,
  stories,
  tagsFilter,
  previewLevelTags = [],
  testUtilsPath = DEFAULT_TEST_UTILS_PATH,
}: {
  code: string
  fileName: string
  configDir: string
  tagsFilter: ResolvedTagsFilter
  stories: StoriesEntry[]
  previewLevelTags?: Tag[]
  testUtilsPath?: string
}): Promise<{ code: string; map: CsfSourceMap }> {
  const parsed = loadCsf(code, {
    fileName,
    transformInlineMeta: true,
    makeTitle: (title) => {
      const result =
        getStoryTitle({
          storyFilePath: fileName,
          configDir,
          stories,
          userTitle: title,
        }) || 'unknown'

      if (result === 'unknown') {
        logger.warn(
          dedent`
            [Storybook]: Could not calculate story title for "${fileName}".
            Please make sure that this file matches the globs included in the "stories" field in your Storybook configuration at "${configDir}".
          `,
        )
      }
      return result
    },
  }).parse()

  const editor = parsed.editor
  const metaExportName = parsed._metaVariableName!
  const metaNode = parsed._metaNode

  if (!metaNode || parsed._metaNodeIsSynthetic || !parsed._meta) {
    throw new Error(
      `The Storybook Rstest plugin could not detect the meta (default export) object in "${fileName}".`,
    )
  }

  const metaTitleProperty = metaNode.properties.find(
    (prop) => prop.type === 'Property' && staticKey(prop) === 'title',
  )

  const metaTitle = q(parsed._meta.title || 'unknown')
  if (!metaTitleProperty) {
    appendToList(editor, objectList(editor, metaNode), [`title: ${metaTitle}`])
  } else if (
    metaTitleProperty.type === 'Property' &&
    !metaTitleProperty.method
  ) {
    if (metaTitleProperty.shorthand) {
      editor.edits.overwrite(
        metaTitleProperty.start,
        metaTitleProperty.end,
        `title: ${metaTitle}`,
      )
    } else {
      editor.edits.overwrite(
        metaTitleProperty.value.start,
        metaTitleProperty.value.end,
        metaTitle,
      )
    }
  }

  const validStories: Record<string, ESTreeNode | null | undefined> = {}
  for (const key of Object.keys(parsed._stories)) {
    const finalTags = combineTags(
      'test',
      'dev',
      ...previewLevelTags,
      ...(parsed.meta?.tags || []),
      ...(parsed._stories[key].tags || []),
    )

    if (isValidTest(finalTags, tagsFilter)) {
      validStories[key] = parsed._storyStatements[key]
    }
  }

  const scopes = editor.scopes
  const rstestTestId = generateUid(scopes, 'test')
  const rstestDescribeId = generateUid(scopes, 'describe')
  const tail = new GeneratedTail()

  if (Object.keys(validStories).length === 0) {
    tail.push(`${rstestDescribeId}.skip(${q('No valid tests found')});`)
    prependStatement(
      editor,
      `import { describe as ${rstestDescribeId} } from "@rstest/core";`,
    )
    return printWithTail(editor, tail, fileName)
  }

  const rstestExpectId = generateUid(scopes, 'expect')
  const testStoryId = generateUid(scopes, 'testStory')
  const normalizeTestPathId = generateUid(scopes, 'normalizeTestPath')
  const isRunningFromThisFileId = generateUid(scopes, 'isRunningFromThisFile')
  const skipTags = JSON.stringify(tagsFilter.skip)
  const componentPath = parsed._rawComponentPath
  const componentName = parsed._componentImportSpecifier?.local.name
  const normalizedFileName = normalize(fileName)

  // Guard against re-running tests when another story file imports exports from this file.
  tail.push(
    `const ${isRunningFromThisFileId} = ${normalizeTestPathId}(${rstestExpectId}.getState().testPath) === ${q(normalizedFileName)};`,
  )

  const testStoryCall = (
    localName: string,
    exportName: string,
    storyId: string,
    testName?: string,
  ) => {
    const properties = [
      `exportName: ${q(exportName)}`,
      `story: ${localName}`,
      `meta: ${metaExportName}`,
      `skipTags: ${skipTags}`,
      `storyId: ${q(storyId)}`,
      ...(componentPath ? [`componentPath: ${q(componentPath)}`] : []),
      ...(componentName ? [`componentName: ${q(componentName)}`] : []),
      ...(testName ? [`testName: ${q(testName)}`] : []),
    ]
    return `${testStoryId}({ ${properties.join(', ')} })`
  }

  tail.push(`if (${isRunningFromThisFileId}) {`)
  for (const [exportName, node] of Object.entries(validStories)) {
    if (node === null || node === undefined) {
      logger.warn(
        dedent`
          [Storybook]: Could not transform "${exportName}" story into test at "${fileName}".
          Please make sure to define stories in the same file and not re-export stories coming from other files.
        `,
      )
      continue
    }

    const localName = parsed._stories[exportName].localName ?? exportName
    const testTitle = parsed._stories[exportName].name ?? exportName
    const storyId = parsed._stories[exportName].id
    const tests = parsed.getStoryTests(exportName)

    if (tests.length > 0) {
      tail.push(
        `  ${rstestDescribeId}(${q(`${testTitle}${DOUBLE_SPACES}`)}, () => {`,
        node,
      )
      tail.push(
        `    ${rstestTestId}("base story", ${testStoryCall(localName, exportName, storyId)});`,
        node,
      )
      for (const { name: testName, node: testNode, id: testId } of tests) {
        tail.push(
          `    ${rstestTestId}(${q(testName)}, ${testStoryCall(localName, exportName, testId, testName)});`,
          testNode,
        )
      }
      tail.push('  });')
      continue
    }

    tail.push(
      `  ${rstestTestId}(${q(testTitle)}, ${testStoryCall(localName, exportName, storyId)});`,
      node,
    )
  }
  tail.push('}')

  const hasTests = Object.keys(validStories).some(
    (exportName) => parsed.getStoryTests(exportName).length > 0,
  )

  prependStatement(
    editor,
    [
      `import { test as ${rstestTestId}, expect as ${rstestExpectId}${hasTests ? `, describe as ${rstestDescribeId}` : ''} } from "@rstest/core";`,
      `import { testStory as ${testStoryId}, normalizeTestPath as ${normalizeTestPathId} } from ${q(testUtilsPath)};`,
    ].join('\n'),
  )

  return printWithTail(editor, tail, fileName)
}
