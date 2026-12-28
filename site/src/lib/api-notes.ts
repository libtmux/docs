export interface ApiNoteItem {
  type: 'note' | 'tip' | 'caution' | 'danger'
  title: string
  text: string
}

export const ROUTINE_NOTE_LIMIT = 3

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
