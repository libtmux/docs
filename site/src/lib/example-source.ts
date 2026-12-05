/** File contents at the immutable port or product revision held by the example cache. */
export interface CachedSource {
  repository: string
  revision: string
  content: string
}

/** Core sources use the port slug. Separate products use "port/product". */
export const exampleSourceKey = (scope: string, file: string) => `${scope}:${file}`
