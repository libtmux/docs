import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const folder = new URL('../../.github/workflows/', import.meta.url)
const workflows = readdirSync(folder).filter((name) => name.endsWith('.yml'))
  .map((name) => ({ name, text: readFileSync(new URL(name, folder), 'utf8') }))

// GitHub lets a job without `timeout-minutes` run for six hours. These keep
// that default until their time on the one-copy layout is known.
const unmeasured = ['test.yml: test']

/** Each job's key and text. */
function jobs(text: string): { key: string, body: string }[] {
  const start = text.indexOf('\njobs:\n')
  return text.slice(start + '\njobs:\n'.length).split(/^ {2}(?=[A-Za-z][\w-]*:\n)/m).slice(1)
    .map((block) => ({ key: block.slice(0, block.indexOf(':')), body: block }))
}

/** Each sign-in step, from its `- ` to the next step or job. An action's steps are indented less than a job's. */
function signIns(text: string): string[] {
  return text.split(/^ {4,6}- |^ {2}(?=\S)/m).filter((step) => step.includes('uses: aws-actions/configure-aws-credentials@'))
}

describe('workflow time limits', () => {
  const all = workflows.flatMap(({ name, text }) => jobs(text).map(({ key, body }) => ({ id: `${name}: ${key}`, body })))

  it('reads every workflow', () => {
    expect(all.map(({ id }) => id)).toEqual(expect.arrayContaining(
      ['deploy-shell.yml: publish-root', 'core-freshness.yml: check', 'test.yml: test'],
    ))
  })

  it('gives every job a limit', () => {
    const unlimited = all.filter(({ body }) => !/^ {4}timeout-minutes: \S/m.test(body)).map(({ id }) => id)
    expect(unlimited, 'add timeout-minutes: about twice the longest normal run, and at least 10').toEqual(unmeasured)
  })

  it('gives every AWS sign-in a limit', () => {
    const action = { name: 'action.yml', text: readFileSync(new URL('../../action.yml', folder), 'utf8') }
    const steps = [...workflows, action].flatMap(({ name, text }) => signIns(text).map((step) => ({ name, step })))
    expect(steps.map(({ name }) => name).sort()).toEqual(['action.yml', 'deploy-shell.yml', 'deploy-shell.yml'])
    for (const { name, step } of steps) {
      expect(step, `${name}: one stuck call fails and is tried again`).toMatch(/^ {8,10}aws-client-timeout-ms: 30000$/m)
      expect(step, `${name}: the step as a whole ends`).toMatch(/^ {8,10}action-timeout-s: 300$/m)
    }
  })
})
