import { Link } from '@rspress/core/theme-original'
import './api-meta.css'

export interface ApiMetaProps {
  addedVersion?: string
  deprecatedVersion?: string
  removedVersion?: string
  inline?: boolean
  /** Render a compact superscript marker for use inside a sentence. */
  sup?: boolean
}

const getReleaseHref = (version: string) =>
  `https://github.com/rstackjs/storybook-rsbuild/releases/tag/v${version.replace(/^v/, '')}`

export const ApiMeta = ({
  addedVersion,
  deprecatedVersion,
  removedVersion,
  inline = false,
  sup = false,
}: ApiMetaProps) => {
  if (sup) {
    return (
      <>
        {addedVersion && (
          <sup className="sb-api-meta__sup sb-api-meta__sup--added rp-not-doc">
            <Link
              href={getReleaseHref(addedVersion)}
              title={`Introduced in v${addedVersion}`}
              aria-label={`Introduced in v${addedVersion}`}
            >
              v{addedVersion}
            </Link>
          </sup>
        )}
        {deprecatedVersion && (
          <sup
            className="sb-api-meta__sup sb-api-meta__sup--deprecated rp-not-doc"
            title={`Deprecated in v${deprecatedVersion}`}
          >
            v{deprecatedVersion}
          </sup>
        )}
        {removedVersion && (
          <sup
            className="sb-api-meta__sup sb-api-meta__sup--removed rp-not-doc"
            title={`Removed in v${removedVersion}`}
          >
            v{removedVersion}
          </sup>
        )}
      </>
    )
  }

  return (
    <div
      className={`${inline ? 'sb-api-meta--inline' : 'sb-api-meta'} rp-not-doc`}
    >
      {addedVersion && (
        <span className="sb-api-meta__tag sb-api-meta__tag--added">
          <Link href={getReleaseHref(addedVersion)}>
            Added in v{addedVersion}
          </Link>
        </span>
      )}
      {deprecatedVersion && (
        <span className="sb-api-meta__tag sb-api-meta__tag--deprecated">
          Deprecated in v{deprecatedVersion}
        </span>
      )}
      {removedVersion && (
        <span className="sb-api-meta__tag sb-api-meta__tag--removed">
          Removed in v{removedVersion}
        </span>
      )}
    </div>
  )
}
