import { expect, test } from 'claude-code/testing'

const SURFACES = ['terminal', 'desktop', 'vscode'] as const
const USAGE = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const BAND = { plugin: 'aperture', component: 'AbovePrompt', requestId: 'band', viewport: { columns: 100, rows: 30 } }
const SELECTED = { text: 'The cache is warm.', requestId: 'row-1' }
const ROW = { plugin: 'aperture', component: 'AssistantMessage', requestId: 'row-1', viewport: { columns: 100, rows: 30 } }

async function startWithSelection($: any, on: any, selection: unknown) {
  on('session.start', () => ({ cwd: '/work' }))
  on('command.register', () => ({ value: undefined }))
  on('ui.selection', () => ({ value: selection }))
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/work' })
  await $.command.run({ command: 'aperture', args: '' })
}

test('the action ring draws its actions on every app', async ($, on) => {
  await startWithSelection($, on, SELECTED)
  for (const surface of SURFACES) {
    const band = await $.ui.mount({ ...BAND, surface, props: { bodyColumns: 80 } })
    expect(await band.find({ key: 'action-tighten' })).toBeDefined()
    expect(await band.find({ key: 'action-plainer' })).toBeDefined()
    expect(await band.find({ key: 'action-expand' })).toBeDefined()
    expect(await band.find({ key: 'dismiss' })).toBeDefined()
    await band.unmount()
  }
})

test('a rewrite is appended-only and cache-safe, and lands as an in-place diff', async ($, on) => {
  const forks: any[] = []
  on('model.fork', ($, e) => {
    forks.push(e)
    return { value: { isAnswered: true, text: 'The cache stays warm.', usage: USAGE } }
  })
  const fills: any[] = []
  on('prompt.fill', ($, e) => {
    fills.push(e)
    return { isFilled: true }
  })
  await startWithSelection($, on, SELECTED)

  const band = await $.ui.mount({ ...BAND, surface: 'terminal', props: { bodyColumns: 80 } })
  await band.press({ key: 'action-tighten' })

  expect(forks.length).toBe(1)
  expect(Object.keys(forks[0])).toEqual(['prompt'])
  expect(forks[0].prompt).toContain('The cache is warm.')

  for (const surface of SURFACES) {
    const row = await $.ui.mount({ ...ROW, surface, props: { text: SELECTED.text, isFirstOfReply: true } })
    expect(await row.find({ type: 'Text', text: /^stays/ })).toBeDefined()
    expect(await row.find({ type: 'Text', text: /^is/ })).toBeDefined()
    const other = await $.ui.mount({ ...ROW, requestId: 'row-2', surface, props: { text: 'Unrelated.', isFirstOfReply: true } })
    expect(await other.find({ type: 'Text', text: /^stays/ })).toBeUndefined()
  }

  await band.press({ key: 'use' })
  expect(fills.length).toBe(1)
  expect(fills[0].mode).toBe('append')
  expect(fills[0].text).toBe('The cache stays warm.')
})
