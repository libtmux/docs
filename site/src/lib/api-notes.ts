export type NoteTopic = 'behavior' | 'encoding' | 'versions' | 'errors' | 'lifecycle'

export const NOTE_TOPIC_LABELS: Record<NoteTopic, string> = {
  behavior: 'Behavior',
  encoding: 'Encoding and keys',
  versions: 'tmux versions',
  errors: 'Errors and platform',
  lifecycle: 'Lifecycle',
}

export interface ApiNoteItem {
  type: 'note' | 'tip' | 'caution' | 'danger'
  title: string
  text: string
  topic?: NoteTopic
}

export const ROUTINE_NOTE_LIMIT = 3

/**
 * Classify an API note into a ledger topic so multi-caveat symbols can be
 * filtered without stacked alert banners.
 */
export function classifyApiNote(note: { kind?: string; type: string; title: string; text: string }): NoteTopic {
  if (note.kind === 'since' || note.kind === 'changed') return 'versions'
  const hay = `${note.title} ${note.text}`.toLowerCase()
  if (/\btmux\s+\d|\badded in\b|\bchanged in\b|\bversion\b|\bdeprecated\b|\bsince\b/.test(hay)) return 'versions'
  if (/\bencoding\b|\butf-?8\b|\bliteral\b|\bescape|\bnewline|\benter\b|\bsemicolon|\bhyphen|\bpayload|\bbytes\b|\bkey name|\bc-m\b/.test(hay)) return 'encoding'
  if (note.type === 'danger' || /\berror\b|\bexception\b|\braises\b|\bdead pane\b|\bwindows\b|\bplatform\b|\bpsmux\b|\bfail|\bpermission\b|\btimeout\b/.test(hay)) return 'errors'
  if (/\bcleanup\b|\bkill\b|\bclose\b|\blifecycle\b|\bowner\b|\bdrop\b|\bexit\b/.test(hay)) return 'lifecycle'
  return 'behavior'
}

/**
 * Partition symbol notes so critical warnings (`caution` and `danger`) always
 * stay visible while excess routine notes collapse behind progressive disclosure.
 */
export function partitionApiNotes<T extends { type: string }>(
  notes: readonly T[],
  limit = ROUTINE_NOTE_LIMIT,
): { visibleNotes: T[]; extraNotes: T[] } {
  const isCritical = (note: T) => note.type === 'caution' || note.type === 'danger'
  const criticalNotes = notes.filter(isCritical)
  const routineNotes = notes.filter((note) => !isCritical(note))
  return {
    visibleNotes: [...criticalNotes, ...routineNotes.slice(0, limit)],
    extraNotes: routineNotes.slice(limit),
  }
}
