import { isBuiltin } from 'node:module'
import {
  findExportDefault,
  getConfigObjectFromMergeArg,
  getEffectiveMergeConfigCall,
  getTargetConfigObject,
  resolveExpression,
} from 'storybook/internal/cli'
import {
  appendToList,
  arrayList,
  type Binding,
  type ESTree as E,
  insertAfterImports,
  itemText,
  objectList,
  parseModule,
  prependToList,
  printMembers,
  SourceEditor,
  statementSpan,
  staticKey,
  walk,
} from 'storybook/internal/csf-tools'
import { RSTEST_PLUGIN_SOURCE } from './constants'

type Member = E.ObjectExpression['properties'][number]

interface MergeContext {
  source: SourceEditor
  target: SourceEditor
}

// Global Rstest options that are invalid inside inline `projects` entries and must remain top-level.
const TOP_LEVEL_RSTEST_PROPERTIES = new Set([
  'reporters',
  'pool',
  'isolate',
  'teardownTimeout',
  'coverage',
  'resolveSnapshotPath',
  'onConsoleLog',
  'bail',
  'onlyFailures',
  'update',
  'passWithNoTests',
  'shard',
  'forceRerunTriggers',
  'outputFile',
  'silent',
  'watch',
])

const findNamedProp = (members: Member[], name: string) =>
  members.find(
    (member): member is E.ObjectProperty =>
      member.type === 'Property' &&
      !member.method &&
      member.kind === 'init' &&
      staticKey(member) === name,
  )

const isProjectsArrayProp = (
  member: Member,
): member is E.ObjectProperty & { value: E.ArrayExpression } =>
  staticKey(member) === 'projects' &&
  (member as E.ObjectProperty).value.type === 'ArrayExpression'

const memberTexts = (
  editor: SourceEditor,
  object: E.ObjectExpression,
  members: Member[],
) =>
  members.map((member) => itemText(editor, objectList(editor, object), member))

const elementTexts = (editor: SourceEditor, array: E.ArrayExpression) =>
  arrayList(editor, array).items.map((element) =>
    itemText(editor, arrayList(editor, array), element),
  )

const findWritableConfigObject = (
  program: E.Program,
  exportDefault: E.ExportDefaultDeclaration,
): E.ObjectExpression | null => {
  const configObject = getTargetConfigObject(program, exportDefault)
  if (configObject) {
    return configObject
  }
  const mergeConfigCall = getEffectiveMergeConfigCall(
    exportDefault.declaration,
    program,
  )
  if (!mergeConfigCall || mergeConfigCall.arguments.length < 2) {
    return null
  }
  const candidates = mergeConfigCall.arguments
    .map((arg) => getConfigObjectFromMergeArg(arg, program))
    .filter((object): object is E.ObjectExpression => object !== null)
  return (
    candidates.find((object) => findNamedProp(object.properties, 'projects')) ??
    candidates[0] ??
    null
  )
}

const normalizeProjectsValue = (
  target: SourceEditor,
  projectsProp: E.ObjectProperty,
): { targetConfig: E.ObjectExpression; projects: E.ArrayExpression } => {
  const value = projectsProp.value
  const valueText = target.source(value)
  const replacement =
    value.type === 'Literal' || value.type === 'TemplateLiteral'
      ? `[${valueText}]`
      : resolveExpression(value, target.program)?.type === 'ArrayExpression'
        ? `[...${valueText}]`
        : `[...((${valueText}) ?? [])]`

  target.edits.overwrite(
    value.start,
    value.end,
    projectsProp.shorthand ? `projects: ${replacement}` : replacement,
  )
  target.commit()

  const exportDefault = findExportDefault(target.program)
  const freshConfig = exportDefault
    ? findWritableConfigObject(target.program, exportDefault)
    : null
  const freshProjects =
    freshConfig && findNamedProp(freshConfig.properties, 'projects')
  if (!freshConfig || !freshProjects || !isProjectsArrayProp(freshProjects)) {
    throw new Error(
      'Could not re-resolve the Rstest config object after normalizing a non-array projects value.',
    )
  }
  return { targetConfig: freshConfig, projects: freshProjects.value }
}

type SplitOutputResult =
  | { kind: 'none' }
  | { kind: 'unsupported' }
  | {
      kind: 'split'
      rootOutputText: string
      unitOutputText?: string
    }

const splitOutputProperty = (
  target: SourceEditor,
  outputProp: E.ObjectProperty | undefined,
  unitIndent: string,
): SplitOutputResult => {
  if (!outputProp) {
    return { kind: 'none' }
  }
  if (outputProp.value.type !== 'ObjectExpression') {
    return { kind: 'unsupported' }
  }

  const distPathMembers: Member[] = []
  const unitOutputMembers: Member[] = []

  for (const member of outputProp.value.properties) {
    if (member.type !== 'Property') {
      return { kind: 'unsupported' }
    }
    const key = staticKey(member)
    if (key === undefined) {
      return { kind: 'unsupported' }
    }
    if (key === 'distPath') {
      distPathMembers.push(member)
    } else {
      unitOutputMembers.push(member)
    }
  }

  if (distPathMembers.length === 0) {
    return { kind: 'none' }
  }

  const rootOutputText = `output: ${printMembers(
    memberTexts(target, outputProp.value, distPathMembers),
    { indent: target.indent, trailingComma: true },
  )}`
  const unitOutputText =
    unitOutputMembers.length > 0
      ? `output: ${printMembers(
          memberTexts(target, outputProp.value, unitOutputMembers),
          { indent: unitIndent, trailingComma: true },
        )}`
      : undefined

  return { kind: 'split', rootOutputText, unitOutputText }
}

const wrapFlatConfigIntoProjects = (
  { source, target }: MergeContext,
  targetConfig: E.ObjectExpression,
  templateConfig: () => E.ObjectExpression,
  splitOutput: Exclude<SplitOutputResult, { kind: 'unsupported' }>,
) => {
  const templateProjects = templateConfig().properties.find(isProjectsArrayProp)
  if (!templateProjects) {
    return
  }

  const outputProp = findNamedProp(targetConfig.properties, 'output')
  const hoisted = targetConfig.properties.filter((member) => {
    const key = staticKey(member)
    return key !== undefined && TOP_LEVEL_RSTEST_PROPERTIES.has(key)
  })
  const projectMembers = targetConfig.properties.filter(
    (member) => !hoisted.includes(member),
  )

  const layout = { indent: source.indent, trailingComma: true }
  const targetObjectList = objectList(target, targetConfig)
  const unitMemberStrings = projectMembers.flatMap((member) => {
    if (member === outputProp && splitOutput.kind === 'split') {
      return splitOutput.unitOutputText ? [splitOutput.unitOutputText] : []
    }
    return [itemText(target, targetObjectList, member)]
  })

  // Rstest stops running the root project once `projects` is non-empty, so
  // always preserve an explicit `unit` project even when no flat keys remain.
  const existingNameProp = findNamedProp(projectMembers, 'name')
  const unitProject = printMembers(
    existingNameProp
      ? unitMemberStrings
      : ["name: 'unit'", ...unitMemberStrings],
    layout,
  )
  prependToList(source, arrayList(source, templateProjects.value), [
    unitProject,
  ])
  source.commit()

  const updatedTemplateConfig = templateConfig()
  const updatedTemplateProjects =
    updatedTemplateConfig.properties.find(isProjectsArrayProp)!
  const projectsMemberText = itemText(
    source,
    objectList(source, updatedTemplateConfig),
    updatedTemplateProjects,
  )

  const nextRootMembers = [
    ...memberTexts(target, targetConfig, hoisted),
    ...(splitOutput.kind === 'split' ? [splitOutput.rootOutputText] : []),
    projectsMemberText,
  ]

  const rootObject = printMembers(nextRootMembers, {
    indent: target.indent,
    trailingComma: true,
  })
  target.edits.overwrite(targetConfig.start, targetConfig.end, rootObject)
}

const importedExport = (binding: Binding) => {
  if (
    binding.kind !== 'import' ||
    binding.declaration?.type !== 'ImportDeclaration'
  ) {
    return undefined
  }
  const specifier = binding.node as E.ImportDeclarationSpecifier
  const source = binding.declaration.source.value.replace(/^node:/, '')
  const name =
    specifier.type === 'ImportNamespaceSpecifier'
      ? '*'
      : specifier.type === 'ImportDefaultSpecifier'
        ? 'default'
        : specifier.imported.type === 'Literal'
          ? specifier.imported.value
          : specifier.imported.name
  return `${name === 'default' && isBuiltin(source) ? '*' : name} from ${source}`
}

const hasConflictingBinding = (
  source: SourceEditor,
  target: SourceEditor,
  at: E.Node,
) => {
  const scope = target.scopes.scopeOf(at)
  const call = findExportDefault(source.program)
    ?.declaration as E.CallExpression
  return [...source.scopes.program.bindings.values()].some((binding) => {
    const existing = scope.lookup(binding.name)
    const merged = binding.references.some(
      (reference) => reference !== call.callee,
    )
    const imported = importedExport(binding)
    return (
      merged && existing && (!imported || importedExport(existing) !== imported)
    )
  })
}

const missingStatements = (source: SourceEditor, target: SourceEditor) => {
  const declared = (name: string) => target.scopes.program.bindings.has(name)
  return source.program.body.flatMap((node) => {
    const text = source.source(statementSpan(source, node))
    if (node.type === 'ImportDeclaration') {
      const name = node.specifiers[0]?.local.name
      if (name === 'defineConfig') {
        return []
      }
      return name && !declared(name) ? [text] : []
    }
    if (node.type === 'VariableDeclaration') {
      const id = node.declarations[0]?.id
      return id?.type === 'Identifier' && !declared(id.name) ? [text] : []
    }
    return []
  })
}

export function isConfigAlreadySetup(
  configPath: string,
  configContent: string,
): boolean {
  let program: E.Program
  try {
    ;({ program } = parseModule(configContent, configPath))
  } catch {
    return false
  }

  const pluginIdentifiers = new Set<string>(['storybookTest'])
  for (const node of program.body) {
    if (
      node.type === 'ImportDeclaration' &&
      node.source.value === RSTEST_PLUGIN_SOURCE
    ) {
      for (const specifier of node.specifiers) {
        pluginIdentifiers.add(specifier.local.name)
      }
    }
  }

  let referenced = false
  walk(program, (node) => {
    if (referenced) {
      return false
    }
    if (
      node.type === 'CallExpression' &&
      node.callee.type === 'Identifier' &&
      pluginIdentifiers.has(node.callee.name)
    ) {
      referenced = true
    }
  })
  return referenced
}

export function updateConfigFile(
  templateCode: string,
  target: SourceEditor,
): boolean {
  const source = new SourceEditor(templateCode)
  const templateConfig = () => {
    const declaration = findExportDefault(source.program)?.declaration
    return declaration?.type === 'CallExpression' &&
      declaration.arguments[0]?.type === 'ObjectExpression'
      ? declaration.arguments[0]
      : null
  }
  const exportDefault = findExportDefault(target.program)
  const targetConfig =
    exportDefault && findWritableConfigObject(target.program, exportDefault)

  if (
    !templateConfig() ||
    !targetConfig ||
    hasConflictingBinding(source, target, targetConfig)
  ) {
    return false
  }

  const existingProjects = findNamedProp(targetConfig.properties, 'projects')
  const templateProjects =
    templateConfig()!.properties.find(isProjectsArrayProp)
  if (!templateProjects) {
    return false
  }

  if (
    !existingProjects &&
    targetConfig.properties.some(
      (member) => member.type !== 'Property' || staticKey(member) === undefined,
    )
  ) {
    return false
  }

  const splitOutput = existingProjects
    ? { kind: 'none' as const }
    : splitOutputProperty(
        target,
        findNamedProp(targetConfig.properties, 'output'),
        source.indent,
      )
  if (splitOutput.kind === 'unsupported') {
    return false
  }

  const statements = missingStatements(source, target)
  if (statements.length > 0) {
    insertAfterImports(target, statements.join('\n'))
  }

  if (existingProjects && isProjectsArrayProp(existingProjects)) {
    appendToList(
      target,
      arrayList(target, existingProjects.value),
      elementTexts(source, templateProjects.value),
    )
  } else if (existingProjects) {
    // Commit pending import edits before normalizing and re-resolving AST spans.
    target.commit()
    const freshDefault = findExportDefault(target.program)!
    const freshConfig = findWritableConfigObject(target.program, freshDefault)!
    const freshProjectsProp = findNamedProp(freshConfig.properties, 'projects')!
    const normalized = normalizeProjectsValue(target, freshProjectsProp)
    appendToList(
      target,
      arrayList(target, normalized.projects),
      elementTexts(source, templateProjects.value),
    )
  } else {
    wrapFlatConfigIntoProjects(
      { source, target },
      targetConfig,
      () => templateConfig()!,
      splitOutput,
    )
  }

  target.commit()
  return true
}
