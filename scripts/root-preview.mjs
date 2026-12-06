const env = process.env
const sha = /^[0-9a-f]{40}$/

async function github(path) {
  const response = await fetch(`${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/${path}`, {
    headers: { Accept: 'application/vnd.github+json', 'Cache-Control': 'no-cache' },
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`GitHub returned HTTP ${response.status} for ${path}`)
  return response.json()
}

async function checkUpload() {
  const requested = Number(env.PR)
  if (!/^[1-9][0-9]*$/.test(env.PR) || !Number.isSafeInteger(requested) ||
      env.EVENT !== 'pull_request' || env.PREFIX !== `pr-${requested}` ||
      !sha.test(env.EXPECTED_HEAD) || !sha.test(env.TESTED_MERGE)) {
    throw new Error('Invalid tested root preview identity')
  }

  const pr = await github(`pulls/${requested}`)
  const sameRepository = [pr?.head, pr?.base].every(side => side?.repo?.full_name === env.GITHUB_REPOSITORY)
  if (pr?.number !== requested || pr.state !== 'open' || pr.mergeable !== true || !sameRepository ||
      pr.head.sha !== env.EXPECTED_HEAD || !sha.test(pr.base.sha) || pr.merge_commit_sha !== env.TESTED_MERGE) {
    throw new Error('Current PR is closed or differs from the tested root preview')
  }

  const merge = await github(`git/commits/${env.TESTED_MERGE}`)
  if (merge?.sha !== env.TESTED_MERGE || !Array.isArray(merge.parents) || merge.parents.length !== 2 ||
      merge.parents[0]?.sha !== pr.base.sha || merge.parents[1]?.sha !== pr.head.sha) {
    throw new Error('Tested root preview does not merge the current base and head')
  }

  if (!Array.isArray(pr.labels) || !pr.labels.every(label => typeof label?.name === 'string')) {
    throw new Error('GitHub returned invalid root preview labels')
  }
  return !pr.labels.some(label => label.name.toLowerCase() === 'no-preview')
}

try {
  if (process.argv[2] !== 'check-upload') throw new Error('Expected check-upload')
  console.log(await checkUpload())
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
