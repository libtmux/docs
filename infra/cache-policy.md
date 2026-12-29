# Cache-Control policy

`aws s3 sync` sets one `--cache-control` value per invocation: every object it
uploads in that run gets the same header. A path class that needs a different
header therefore needs its own sync pass. There are two classes: pages, which
are rebuilt at the same address, and content-hashed assets, whose address
changes with their bytes.

None of this does anything unless the distribution's cache behavior actually
forwards the origin's `Cache-Control` header — attach the managed
`CachingOptimized` policy, or a custom one with min/default TTL at `0`, not a
fixed-TTL policy that ignores the header outright.

## Path classes

| Path class | Example | Cache-Control | Written | Invalidated? |
| --- | --- | --- | --- | --- |
| Front page | `/` | `public, max-age=0, s-maxage=300` | every deploy of the shared pages | **yes**, the one path still spent |
| Shared pages | `/meta/linking/` | `public, max-age=0, s-maxage=300` | every deploy of the shared pages | no, expires in 5 min |
| A port's tree | `/py/guides/` | `public, max-age=0, s-maxage=300` | every push to the port's default branch, and every release tag | no, expires in 5 min |
| tmux's documents | `/tmux/3.7c/manual/` | `public, max-age=0, s-maxage=300` | every push to this repository | no, expires in 5 min |
| Preview | `/pr-123/`, `/pr-py-42/` | `public, max-age=0, s-maxage=300` | every push to the pull request | no, and it is deleted when the pull request closes |
| Error page | `/404.html` | `public, max-age=0, s-maxage=300` | every deploy of the shared pages | no, expires in 5 min |
| Content-hashed assets | `/py/_astro/*.css` | `public, max-age=31536000, immutable` | when the hash changes | never: the name changes instead |

No page is immutable. A port's address outlives any one release, so a page
cached for a year would keep showing the previous one.

Don't split by file extension instead of by path class. `searchindex.js` /
`objects.inv`-equivalents and `sitemap.xml` are non-HTML *and* mutable —
exactly why today's `libtmux.git-pull.com` workflow already invalidates two of
them by name (see README). An `--exclude "*.html"` pass would hand them a
year of `immutable` by accident.

## JSON above 10,000,000 bytes is stored gzipped

CloudFront compresses an object only when it is between 1,000 and 10,000,000
bytes. A larger file crosses from the origin whole on every fetch that reaches
it, whatever the client accepts. The `targets.json` catalogs at the site root
and under `tmux/` are the biggest such files, and a port's catalog can pass the
limit as it grows.

Both writers of the bucket, `scripts/publish-root.sh` and
`reusable-deploy.yml`, therefore upload every `*.json` file over the limit
gzipped, with `Content-Encoding: gzip`, `Content-Type: application/json` and
the `Cache-Control` of its path class. `scripts/large-json.sh` holds the limit
and the upload. Inventories (`*.inv`) stay as built: Sphinx already compresses
their bodies, so gzip saves them almost nothing.

`sync` compares sizes, so it would find the stored gzip smaller than the local
file and upload the file again without the encoding. Each `cp` and `sync`
therefore excludes these files by exact path, and the gzipped copies go up in
one pass at the end. An exclude names only files the build still has, so
`--delete` still removes the object of a file the build drops.

Clients that ask for gzip, such as browsers, `curl --compressed`, Node's
`fetch`, Go's default transport and Python's `requests`, decode the response.
By its compression documentation Cloudflare decodes it for a client that sends
no `Accept-Encoding`. CloudFront itself returns the stored bytes to every
client, because S3 does no content negotiation, so a client that reaches the
distribution directly and does not decode gets gzip. `aws s3 cp` and
`aws s3 sync` also download the stored bytes.
`scripts/compose-published-inventory.mjs` decodes a catalog before it uses it.

## Two sync passes

Assets go up first and the sync never deletes one, so a page a browser still
holds can load the files it names. Pages go up second, with `--delete`:

```console
$ aws s3 sync ./dist/ \
    s3://libtmux-docs/py/ \
    --delete \
    --exclude "_astro/*" \
    --cache-control "public, max-age=0, s-maxage=300"
```

Both passes are scoped to one tree's prefix, never the bucket root; see
`README.md`'s note on `--delete`.

`sync --delete` only removes objects the *current invocation's* file filter would have
uploaded; a file excluded from one pass by `--exclude`/`--include` is excluded
from that pass's delete too.

## Old assets go after 30 days

Every publish sends all of its assets again, so the date of an asset is the last
time a build had it. Once the pages are up, `scripts/expire-assets.sh` removes
each asset that the build does not hold and no publish has sent for 30 days.

Do not give an `_astro/` folder an S3 lifecycle rule instead. A rule goes by age
alone, and it would remove the styles of a port that has not published for that
long. Lifecycle rules cover what nothing reads: previews under `pr-` after 30
days, and the replaced or deleted version of any object after one day.

## Migrating already-published prefixes

`sync` only sets headers on objects it actually uploads. Any prefix published
before this policy existed has no `Cache-Control` at all and needs one
backfill pass to pick up its class's header without re-uploading content:

```console
$ aws s3 cp s3://libtmux-docs/py/ \
    s3://libtmux-docs/py/ \
    --recursive \
    --metadata-directive REPLACE \
    --cache-control "public, max-age=0, s-maxage=300"
```

## Invalidation: almost never

`deploy-shell.yml` invalidates one path, the front page, and the port
publisher none:

```console
$ aws cloudfront create-invalidation \
    --distribution-id "$LIBTMUX_DOCS_DISTRIBUTION" \
    --paths "/index.html"
```

The path is `/index.html` because the edge function rewrites `/` to it before
CloudFront looks the request up. Everything else is left to expire. Every page is written with `s-maxage=300`,
so the edge refreshes it within five minutes unprompted. The front page is the
exception only because it is what a person reloads to see whether a deploy
landed.

### What a path costs

The quota is 1,000 free paths per **account** per month — across every
distribution in it, not per distribution, so this site shares the allowance
with every other site in `~/work/tf-config`. Above that, AWS charges per
path.

A wildcard counts as a single path regardless of how many objects it matches:
`/*` against a bucket of 100,000 objects is one path, not 100,000. The charge
is per path *submitted*, so bundling many paths into one `create-invalidation`
call saves nothing.

That makes the direct cost of invalidation small at any realistic cadence.
It is not why this policy invalidates so little: the reason is that a path
buys five minutes against `s-maxage=300`, and mostly on pages nobody has
requested yet.

See <https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/PayingForInvalidation.html>.

### Cloudflare in front

Cloudflare never sees a CloudFront invalidation. It has its own edge cache, so
a purge there is a separate action. The zone caches pages, catalogs and
inventories for the origin's `s-maxage`, through one Cache Rule in the
`http_request_cache_settings` phase, "Cache HTML, catalogs and inventories for
the origin s-maxage (libtmux/docs#255)":

```text
(http.host eq "libtmux.org" and (ends_with(http.request.uri.path, "/") or ends_with(http.request.uri.path, ".html") or ends_with(http.request.uri.path, ".json") or ends_with(http.request.uri.path, ".inv")))
```

The action is `set_cache_settings` with `cache` true and both the edge TTL and
the browser TTL set to `respect_origin`. A page, catalog or inventory is kept
for the `s-maxage=300` the origin sends, and the browser follows `max-age=0`.
A forwarded address, which the origin marks `no-store` while its redirect is
temporary, bypasses the cache. A missing page answers 404 with the not-found
page's own `s-maxage=300`, so a page published at that address can take five
minutes to appear. Tiered Caching and Smart Tiered Cache are on, so one
upper-tier cache fetches from CloudFront in place of every Cloudflare data
center.

Measured on the live site on 2026-11-04, after the rule went live, when the
site was still published below `/en/`:

```console
$ curl -sI https://libtmux.org/en/ | grep -i cf-cache-status
cf-cache-status: MISS
$ curl -sI https://libtmux.org/en/ | grep -i cf-cache-status
cf-cache-status: HIT
$ curl -sI https://libtmux.org/en/py/ | grep -i cf-cache-status
cf-cache-status: BYPASS
```

`objects.inv` answered `MISS` and then `HIT` as the pages did, the 302 stayed
`BYPASS`, and Cloudflare still injected the Web Analytics beacon into cached
HTML. The change added no billable usage.

So Cloudflare adds a staleness window of the origin's five minutes after a
deploy, the same bound CloudFront has, and a deploy needs no purge. A longer
edge TTL, a day for example, would need a Cloudflare purge after each publish.
That takes an API token with Zone Cache Purge permission as a workflow secret,
which is not set up.

Terraform (`tf-config`) does not manage the Cache Rule or the tiered-cache
settings. It manages the zone's DNS, email routing and the `email_obfuscation`
setting only, so this rule lives on the zone, and this section is its record.
