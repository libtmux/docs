import { execFileSync } from 'node:child_process'

const env = process.env
const historyPageSize = 20
const recentPageSize = 8

const validNumber = value => Number.isSafeInteger(value) && value > 0

function number(value, name) {
  const parsed = Number(value)
  if (!/^[1-9][0-9]*$/.test(value) || !validNumber(parsed)) throw new Error(`Invalid ${name}`)
  return parsed
}

async function github(path, token = env.GH_TOKEN) {
  const headers = { Accept: 'application/vnd.github+json', 'Cache-Control': 'no-cache' }
  if (token) headers.Authorization = `Bearer ${token}`
  const response = await fetch(`${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/${path}`, {
    headers, redirect: 'error', signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for ${path}`)
  return { data: await response.json(), links: response.headers.get('link') }
}

const sameRepository = pr => [pr.head, pr.base].every(side => side?.repo?.full_name === env.GITHUB_REPOSITORY)

function closedInPage(data, min, max, expectedStates) {
  if (!Array.isArray(data) || data.length < min || data.length > max ||
      !data.every(pr => validNumber(pr?.number) && expectedStates.includes(pr.state))) {
    throw new Error('GitHub returned an incomplete or invalid pull request page')
  }
  return data.filter(pr => pr.state === 'closed' && sameRepository(pr)).map(pr => pr.number)
}

async function plan() {
  const run = number(env.GITHUB_RUN_NUMBER, 'cleanup run number')
  const historyPath = `pulls?state=all&sort=created&direction=asc&per_page=${historyPageSize}&page=`
  const first = await github(`${historyPath}1`)
  const lastLink = first.links?.match(/<([^>]+)>;\s*rel="last"/)?.[1]
  if (first.links && !lastLink) throw new Error('GitHub did not identify the last historical pull request page')
  const last = lastLink ? number(new URL(lastLink).searchParams.get('page'), 'last pull request page') : 1
  const page = (run - 1) % last + 1
  const historyStates = ['open', 'closed']
  const firstCandidates = closedInPage(first.data, last > 1 ? historyPageSize : 0, historyPageSize, historyStates)
  const historical = page === 1 ? firstCandidates : closedInPage(
    (await github(`${historyPath}${page}`)).data,
    page < last ? historyPageSize : 1,
    historyPageSize,
    historyStates,
  )
  const recent = await github(`pulls?state=closed&sort=updated&direction=desc&per_page=${recentPageSize}&page=1`)
  const latest = closedInPage(recent.data, recent.links ? recentPageSize : 0, recentPageSize, ['closed'])
  return [...new Set([...historical, ...latest])].sort((a, b) => a - b)
}

function existingPreviews() {
  const candidates = JSON.parse(env.CANDIDATES)
  if (!Array.isArray(candidates) || candidates.length > historyPageSize + recentPageSize || !candidates.every(validNumber)) {
    throw new Error('Invalid preview candidates')
  }
  if (candidates.length && !env.BUCKET) throw new Error('Missing preview bucket')

  let failed = 0
  const existing = candidates.filter(pr => {
    const prefix = `pr-${pr}/`
    try {
      const response = JSON.parse(execFileSync('aws', [
        's3api', 'list-objects-v2', '--bucket', env.BUCKET, '--prefix', prefix,
        '--max-keys', '1', '--no-paginate', '--output', 'json',
      ], { encoding: 'utf8', timeout: 15_000 }))
      const keys = response?.Contents ?? []
      if (response?.Prefix !== prefix || !Array.isArray(keys) || keys.length > 1 || response.KeyCount !== keys.length ||
          !keys.every(entry => typeof entry?.Key === 'string' && entry.Key.startsWith(prefix)) || (!keys.length && response.IsTruncated)) {
        throw new Error('Invalid preview inventory')
      }
      return keys.length > 0
    } catch {
      failed++
      console.warn(`::warning::Could not inspect the preview at ${prefix}`)
      return false
    }
  })
  if (failed && failed === candidates.length) throw new Error('Could not inspect any eligible preview prefix')
  return existing
}

async function checkDeletion() {
  const requested = number(env.PR, 'root preview pull request number')
  const { data: pr } = await github(`pulls/${requested}`)
  if (pr?.number !== requested || !['open', 'closed'].includes(pr.state)) {
    throw new Error('GitHub returned an invalid pull request identity')
  }
  return pr.state === 'closed' && sameRepository(pr)
}

async function checkUpload() {
  const requested = number(env.PR, 'root preview pull request number')
  const sha = /^[0-9a-f]{40}$/
  if (env.EVENT !== 'pull_request' || env.PREFIX !== `pr-${requested}` || !sha.test(env.EXPECTED_HEAD) || !sha.test(env.TESTED_MERGE)) {
    throw new Error('Invalid tested root preview identity')
  }
  // The root website and its PR data are public. The upload job keeps its existing token permissions.
  const { data: pr } = await github(`pulls/${requested}`, '')
  if (pr?.number !== requested || pr.state !== 'open' || pr.mergeable !== true || !sameRepository(pr) ||
      pr.head.sha !== env.EXPECTED_HEAD || !sha.test(pr.base.sha) || pr.merge_commit_sha !== env.TESTED_MERGE) {
    throw new Error('Current PR is closed or differs from the tested root preview')
  }
  const { data: merge } = await github(`git/commits/${env.TESTED_MERGE}`, '')
  if (merge?.sha !== env.TESTED_MERGE || !Array.isArray(merge.parents) || merge.parents.length !== 2 ||
      merge.parents[0]?.sha !== pr.base.sha || merge.parents[1]?.sha !== pr.head.sha) {
    throw new Error('Tested root preview does not merge the current base and head')
  }
}

try {
  switch (process.argv[2]) {
    case 'plan':
      console.log(JSON.stringify(await plan()))
      break
    case 'probe':
      console.log(JSON.stringify(existingPreviews()))
      break
    case 'check-deletion':
      console.log(await checkDeletion())
      break
    case 'check-upload':
      await checkUpload()
      break
    default:
      throw new Error('Expected plan, probe, check-deletion or check-upload')
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
