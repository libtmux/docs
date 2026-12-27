# infra

Hosting for libtmux.org: one S3 bucket, one CloudFront distribution with
Origin Access Control, one small viewer-request CloudFront Function, with
Cloudflare kept in front the way it already is today.

## Files here

| File | Owns |
| --- | --- |
| `cloudfront-function.js` | Viewer-request logic: directory index, extensionless-to-trailing-slash redirect, and forwarding of addresses from when the site had languages and port versions. |
| `bucket-policy.json` | Grants the CloudFront distribution (and only that distribution) read access to the bucket, scoped by `AWS:SourceArn`. |
| `cache-policy.md` | `Cache-Control` per path class, and what to invalidate. |

Deploy workflows, the OIDC trust policy, and per-repo IAM live in each port
repo's own CI, not here — this directory is the shared distribution's
configuration, owned once, referenced by every port's pipeline.

## Where this sits today, and where it's going

`libtmux.org` is served through Cloudflare from this distribution. It started as
a fresh distribution, not a migration of live traffic.

The existing docs domain, `libtmux.git-pull.com`, already runs the same
layering this design keeps: Cloudflare in front of CloudFront in front of S3
(confirmed from live response headers — `server: cloudflare` alongside
`x-cache: Hit from cloudfront`). Its deploy step syncs Sphinx's `dirhtml`
output to the **bucket root** with `--delete` and sets no `Cache-Control` at
all. Both of those are bugs that must not migrate forward:

- `--delete` at the bucket root erases every other port the moment a second
  one shares the bucket. Every `sync` in this design is scoped to one tree's
  prefix (`s3://libtmux-docs/py/`, never `s3://libtmux-docs/`).
- No `Cache-Control` means every page rides CloudFront's default TTL until it
  happens to expire, which is why `libtmux.git-pull.com`'s workflow has to
  invalidate three files by name after every deploy instead of relying on
  headers. `cache-policy.md` replaces "invalidate by name" with "cache by
  class."

## Origin: the S3 REST endpoint, not the website endpoint

OAC requires the bucket's REST endpoint. The S3 *website* endpoint is
HTTP-only and requires the bucket (or the objects in it) to be public, which
defeats the point of OAC. The cost of that choice: the REST endpoint has no
built-in `/foo/` → `/foo/index.html` rewrite — that behavior belongs to the
website endpoint alone — so `cloudfront-function.js` has to do it.

`bucket-policy.json` grants `s3:GetObject` only, to the CloudFront service
principal, conditioned on this one distribution's ARN. It deliberately grants
no `s3:ListBucket`, so a missing object returns a raw `AccessDenied` XML body
with a 403 status, not a 404 — the permission that would let S3 tell the
difference and return `NoSuchKey`/404 is exactly the one this policy omits,
and OAC's private-bucket model has no
equivalent of a website endpoint's error document. Fix that at the
distribution, not the bucket policy: add a custom error response remapping
403 to 404, serving `/404.html`, with `ErrorCachingMinTTL` set to a chosen
number (e.g. `60`) rather than left at whatever CloudFront defaults to today —
a low, explicit value means a page published moments after a stale 403 was
cached doesn't stay 404-shaped for long. One `/404.html`, owned by the shell
and served from the bucket root, not per-port. Worth naming plainly: this
remap also hides a genuine OAC misconfiguration (a broken bucket policy)
behind the same 404 page — if every path 404s, check the policy before
assuming content is missing.

Swift needs no special handling anywhere in this stack.
`--transform-for-static-hosting` writes a real `index.html` per DocC route at
build time (verified against swift-docc's
`StaticHostableTransformer.transform()`, which walks every JSON file under
`data/` in the archive) — every DocC page is a genuine S3 object,
indistinguishable at the origin from the other seven generators' output. Do
not add a SPA fallback for it; there is nothing for a fallback to catch.

## PR previews: `pr-<n>/` in this bucket

A same-repository pull request publishes its audited build to `pr-<n>/` in
`s3://libtmux-docs` through the `docs-preview` environment (`test.yml`'s
`publish-preview` job). Its role can write and delete only under `pr-*`. A
port's own previews sit at `pr-<port>-<n>/`, with a role narrowed to
`pr-<port>-*`. A fork's pull request builds and audits with no AWS credentials
and publishes nothing, so no page a fork controls is served from
`libtmux.org`.

`pr-preview-cleanup.yml` deletes the prefix when its pull request closes. A
bucket lifecycle rule expires objects under `pr-` after 30 days, as the
backstop for a cleanup that never runs. One rule covers both kinds of preview.

## Addresses the site used to have

The site was published below a language, `/en/`, with a folder per release of
each port: `/en/go/latest/core/`. It now has one tree: shared pages at `/`, a
port at `/<port>/`, and tmux's documents at `/tmux/<version>/`. The function
answers an old address with its new one in a single redirect:

| Old address | New address |
| --- | --- |
| `/en/` | `/` |
| `/en/go/latest/core/` | `/go/core/` |
| `/en/py/v0.46.2/reference/libtmux-pane/` | `/py/reference/libtmux-pane/` |
| `/en/tmux/3.7c/manual/` | `/tmux/3.7c/manual/` |
| `/en/dotnet/latest/api/libtmux.client` | `/csharp/api/libtmux.client/` |
| `/ja/concepts/` | `/tmux/concepts/` |

Only `en` and `ja` count as a language. Every other first segment is an address
of its own, so a two-letter port such as `/py/` or `/go/` is never mistaken for
one.

`PERMANENT` in the function is `false` until the new addresses have served for a
week. While it is, a forwarded address answers 302 with `no-store`, so a mistake
can be undone: browsers keep a permanent redirect for good. Set it to `true`
afterwards, and the same addresses answer 301.

At the switch, the edge can still hold `/` → `/en/` for five minutes while the
new function sends `/en/` → `/`. Make `/` answer `no-store` one publish earlier,
or a reader can be sent back and forth until that entry expires.

## Cloudflare's role

Cloudflare stays in front, proxying (orange-cloud) the zone, exactly as
`libtmux.git-pull.com` does today. It has its own edge cache, entirely
separate from CloudFront's — a CloudFront invalidation does not reach it. With
Cache Rules set to respect origin headers, `cache-policy.md`'s `s-maxage=300`
on mutable paths bounds Cloudflare's own staleness window to five minutes
after a deploy. That is the number to accept if the goal is retiring the
purge-everything step the current pipeline runs on every deploy; if five
minutes of possible staleness is unacceptable, keep a purge step as a
zero-staleness fallback layered on top, not a replacement for the
Cache-Control split.


## Viewer-request rules

`site/test/edge-redirects.test.ts` runs each of these through the function:

| Request URI | Result |
| --- | --- |
| `/` | rewrite to `/index.html` |
| `/py/` | rewrite to `/py/index.html` |
| `/py` | 301 to `/py/` |
| `/csharp/api/libtmux.client` | 301 with a trailing slash; `client` is not an asset extension |
| `/tmux/3.7c/` | to `/tmux/3.7c/manual/`, because a tmux version has no page of its own |
| `/py/reference/objects.inv` | passes through, which is how an external Sphinx project resolves intersphinx into this site |
| `/py/api/.buildinfo` | passes through; a leading dot is a separator like any other |
| `/robots.txt` | passes through |
| `/en/py/latest/reference/` | to `/py/reference/`, as above |
| `/en//example.com/` | passes through unchanged and gets the 404: a redirect to `//example.com/` would leave the site |

A genuinely missing path is safe: `/nope` 301s to `/nope/`, which the bucket
answers with 403, and the distribution remaps that to `/404.html`.

Swift's DocC output needs no rule of its own: `--transform-for-static-hosting`
writes a real `index.html` per route, so every DocC page is a genuine object.
An SPA fallback here would only paper over a non-static build.
