import { ACTIONS, buildRewritePrompt, wordDiff } from './rewrite.js'

const DISMISS_HOTKEY = '0'

let ring = null

function redraw($) {
  $.ui.invalidate('ui.render')
}

function preview(text) {
  const flat = text.replace(/\s+/g, ' ')
  return flat.length > 60 ? flat.slice(0, 60) + '…' : flat
}

function diffNodes({ Text }, segments) {
  return segments.map(({ op, text }) => {
    if (op === 'same') return text + ' '
    if (op === 'del') return Text({ strikethrough: true, color: 'red', children: [text + ' '] })
    return Text({ bold: true, color: 'green', children: [text + ' '] })
  })
}

function rewriteCard(ui, r) {
  const { Box, Text } = ui
  const note = r.diff.tooLong ? ' · selection too long for a word diff, whole rewrite shown' : ''
  return Box({
    flexDirection: 'column',
    borderStyle: 'round',
    children: [
      Text({ dimColor: true, children: ['Aperture · ' + r.action.label + note] }),
      Text({ children: diffNodes(ui, r.diff.segments) }),
    ],
  })
}

function dismissButton(ui, $) {
  return ui.Button({
    key: 'dismiss',
    label: 'Dismiss',
    hotkey: DISMISS_HOTKEY,
    plain: true,
    onPress: () => {
      ring = null
      redraw($)
    },
  })
}

function bandRows(ui, $) {
  const { Box, Text, Button } = ui
  const head = Text({ bold: true, children: ['Aperture · “' + preview(ring.passage) + '”'] })
  const actionRow = (children) => Box({ flexDirection: 'row', columnGap: 3, children })

  if (ring.phase === 'selected') {
    const actions = ACTIONS.map((action, i) =>
      Button({
        key: 'action-' + action.id,
        label: action.label,
        hotkey: String(i + 1),
        plain: true,
        onPress: () => rewrite($, action),
      }),
    )
    return [head, actionRow([...actions, dismissButton(ui, $)])]
  }
  if (ring.phase === 'rewriting') {
    return [head, Text({ dimColor: true, children: ['Rewriting…'] })]
  }
  if (ring.phase === 'failed') {
    return [head, Text({ children: ['Rewrite failed: ' + ring.reason] }), actionRow([dismissButton(ui, $)])]
  }
  const rows = [head]
  if (ring.requestId === undefined) rows.push(rewriteCard(ui, ring))
  rows.push(
    actionRow([
      Button({
        key: 'use',
        label: 'Use as prompt',
        hotkey: '1',
        plain: true,
        onPress: () => useAsPrompt($),
      }),
      dismissButton(ui, $),
    ]),
  )
  return rows
}

async function rewrite($, action) {
  const mine = { ...ring, phase: 'rewriting', action }
  ring = mine
  redraw($)
  let reply
  try {
    reply = await $.model.fork({ prompt: buildRewritePrompt(action.instruction, mine.passage) })
  } catch (error) {
    reply = { isAnswered: false, reason: String(error?.message ?? error) }
  }
  if (ring !== mine) return
  if (reply.isAnswered) {
    const rewritten = reply.text.trim()
    ring = { ...mine, phase: 'ready', rewritten, diff: wordDiff(mine.passage, rewritten) }
  } else {
    ring = { ...mine, phase: 'failed', reason: reply.reason }
  }
  redraw($)
}

async function useAsPrompt($) {
  const mine = ring
  const filled = await $.prompt.fill({ text: mine.rewritten, mode: 'append' })
  ring = filled.isFilled ? null : { ...mine, phase: 'failed', reason: 'the prompt box is not open' }
  redraw($)
}

export function register(on) {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'aperture', description: 'Rewrite the selected transcript text' })
    return next(e)
  })

  on('command.run', { command: 'aperture' }, async ($) => {
    const selected = await $.ui.selection()
    if (selected === undefined || selected.text.trim() === '') {
      return {
        text: 'No selection seen. Select transcript text in fullscreen rendering, then run /aperture.',
        isTextDisplayOnly: true,
      }
    }
    ring = { phase: 'selected', passage: selected.text.trim(), requestId: selected.requestId }
    redraw($)
    return {}
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (ring === null) return next(e)
    const ui = $.ui.resolve(e)
    return ui.Box({ flexDirection: 'column', children: bandRows(ui, $) })
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    if (ring === null || ring.phase !== 'ready' || ring.requestId === undefined || e.requestId !== ring.requestId) {
      return next(e)
    }
    const theirs = await next(e)
    const ui = $.ui.resolve(e)
    return ui.Box({ flexDirection: 'column', children: [theirs, rewriteCard(ui, ring)] })
  })
}
