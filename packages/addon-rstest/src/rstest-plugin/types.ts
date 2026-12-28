/**
 * Tag filters controlling which stories are transformed into tests or marked skipped.
 */
export interface TagsFilter {
  /** Only include stories matching at least one of these tags. Defaults to `['test']`. */
  include?: string[]
  /** Exclude stories matching any of these tags. */
  exclude?: string[]
  /** Mark matching stories as skipped in Rstest instead of excluding them. */
  skip?: string[]
}

export interface ResolvedTagsFilter {
  include: string[]
  exclude: string[]
  skip: string[]
}

/**
 * Options for the `storybookTest` Rstest/Rsbuild plugin.
 */
export interface StorybookTestOptions {
  /**
   * Directory containing the Storybook configuration, relative to `process.cwd()`
   * or absolute.
   *
   * @default '.storybook'
   */
  configDir?: string
  /**
   * Optional command used to start Storybook when it is not already running.
   *
   * @default undefined
   */
  storybookScript?: string
  /**
   * URL where Storybook is hosted, used to build debug links on failed stories.
   *
   * @default 'http://localhost:6006'
   */
  storybookUrl?: string
  /**
   * Tags to include, exclude, or skip when transforming stories into tests.
   */
  tags?: TagsFilter
  /**
   * Disable `@storybook/addon-docs` preview annotations and stub `.mdx` imports
   * during test runs.
   *
   * @default true
   */
  disableAddonDocs?: boolean
  /**
   * Globals applied to every story executed in this Rstest project.
   *
   * @default {}
   */
  initialGlobals?: Record<string, unknown>
}

export type UserOptions = StorybookTestOptions
