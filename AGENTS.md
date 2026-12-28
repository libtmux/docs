# AGENTS.md

libtmux.org: the unified documentation site for the libtmux language ports.
A pnpm workspace with an owned Astro shell, API extraction, and a Tailwind
theme plugin.

Follow the conventions already in the tree, and keep changes scoped to the
requested work.

## Which policy applies

- Environment, Oxlint, formatting, tests, and pull requests:
  [CONTRIBUTING.md](.github/CONTRIBUTING.md).
- Documentation, user-facing text, comments, and commits: [WRITING.md](WRITING.md).
- Bringing port pages up to date after a release (Core data, the release
  registry, the publisher approval, and port pins):
  [RELEASE.md](.github/RELEASE.md).
- Visual tokens, component anatomy, and page-family rules: the libtmux.org
  design system ([libtmux/design](https://github.com/libtmux/design)),
  implemented in `site/src/styles` and `site/src/components`. The decided
  patterns a change here has to keep: [DESIGN.md](.github/DESIGN.md).

Each guide is the single home for its subject.

## What is here

| Path | What it owns |
| ---- | ------------ |
| `site/` | Astro layouts, components, content, and reference pages. |
| `site/src/lib/ports.ts` | What a port is: identity, repository, renderer, and checkout/worktree location. |
| `site/src/data/ports.json` | Which repository owns each port's address. The ports' own content is in their repositories' `docs` folders. |
| `site/src/lib/versions.ts` | Version types, build identity, canonical URLs, and robots policy. |
| `packages/api-model/` | API extraction and the shared reference model. |
| `packages/theme/` | The Tailwind theme plugin, consumed as TypeScript source. |
| `scripts/` | Site assembly, generated data, and validation. |
| `infra/` | Hosting configuration and deployment notes. |
| `notes/` | Architecture and port integration guidance. |

Read the port and version modules before trusting summaries of them.
`notes/research/00-DECISIONS.md` governs its research folder; implementation
facts come from the code.

## Change discipline

- Make the smallest coherent change that solves the verified problem.
- Reuse existing files, helpers, components, and tests before adding new ones.
- Add files for distinct responsibilities or independent reuse, not one-line
  re-exports or single-use helpers.
- Keep port and version decisions in their existing shared modules.
- Use owned Astro components; do not adopt Starlight, Docusaurus, or another
  documentation framework. Extend the shell with small integrations, as in
  `site/src/integrations/pagefind.ts`.
- Keep TypeScript on the workspace's 6.x catalog entry; do not bump it to 7.
  See [Toolchain constraints](.github/CONTRIBUTING.md#toolchain-constraints).
- Add colour, spacing, and size values as named custom properties beside the
  existing ones; do not introduce literal colours in component styles.
- Run `site/scripts/check-style-parity.mjs` for badge, signature, and kind
  colour changes, and the layout-shift probe (`site/scripts/check-page-readiness.mjs`)
  for layout changes to players, tabs, filters, or panes.

## Repository boundaries

Push this repository's branches and pull requests to `libtmux/docs`.
Never push to a port repository from this repository's work. Commit port
docs-tooling changes on that port's `docs-site` worktree branch and hand
them to the maintainer for review and
publication. Keep those worktrees alongside their normal checkouts, using
`checkout` and `worktree` in `ports.ts`.

Scope `aws s3 sync --delete` to one job's own prefix, never a bucket root or
an entire language root.

## Python typing

Give callers the most precise signature that covers supported behavior. Use
`object` for a parameter only when every value is valid or when the function
accepts unknown input for validation. Narrow unknown values before using them.
Reserve `Any` for an inherently dynamic interface where Python cannot express
the input contract. Explain the reason there and keep unchecked values out of
the rest of the API.

Before weakening a type, inspect real callers and try a precise alternative.
A union can describe known alternatives, a protocol can name the operations a
caller must provide, and a type parameter can preserve the relationship between
an input and its result. Try both a supported call and a plausible misuse with
ty. Check what downstream callers infer, whether the error is understandable,
and whether existing valid calls still work. Never widen a type, cast a value,
or suppress a diagnostic solely to make the checker pass.

## References

- [README.md](README.md)
- [Architecture](notes/architecture.md)
- [Adding a port](notes/adding-a-port.md)

## Merging pull requests

Use a descriptive subject ending in the actual PR number: `Title (#PRNUM)`.
Follow it with `what:` and `why:` sections describing the delivered features,
fixes and their purpose. For pins, compare the old and new upstream trees
and summarize the behavior adopted, including any language-specific scope.
Keep source refs in the body as provenance. Never use the default
`Merge pull request ... from ...` subject.

Pass the subject and body explicitly to the merge command. Read back the
resulting commit message before starting another merge.
