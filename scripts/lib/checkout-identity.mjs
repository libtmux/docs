/** Which repository and commit a checkout holds. */
import { execFileSync } from 'node:child_process'

const git = (directory, ...args) => execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8' }).trim()
const check = (condition, message) => { if (!condition) throw new Error(`publication-provenance: ${message}`) }

export function checkoutIdentity(directory) {
  const origin = git(directory, 'remote', 'get-url', 'origin')
  const repository = /^(?:https:\/\/github\.com\/|git@github\.com:|(?:git\+)?ssh:\/\/git@github\.com\/)([^/]+\/[^/]+?)(?:\.git)?$/.exec(origin)?.[1]
  check(repository, `checkout has no GitHub origin: ${directory}`)
  const sha = git(directory, 'rev-parse', 'HEAD')
  check(/^[0-9a-f]{40}$/.test(sha), 'checkout HEAD must be a full SHA')
  return { repository, sha, dirty: git(directory, 'status', '--porcelain', '--untracked-files=normal') !== '' }
}
