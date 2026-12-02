// The notes board's posts. They're written as Markdown files in content/notes/ (see
// docs/writing-notes.md) and read at build time by modules/notes.ts; this file only adds the
// small helpers the board and the reading sheet share.
import { notes as all, type NoteData } from '#notes'

export type Note = NoteData

/** Newest first: the board's left end. */
export const notes: Note[] = all

/** A post counts as new for this many days after its date. */
export const NEW_DAYS = 14

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

/** "16:40" → "4:40 PM". */
function clock(time: string) {
  const [h, m] = time.split(':').map(Number) as [number, number]
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

/**
 * How a note's date is shown: "2026/11/10", or "2026/11/10 at 12:00 PM" when the post gives a time.
 * A calendar date and a wall-clock time, so no time zone can shift them.
 */
export function formatDate(n: Pick<Note, 'date' | 'time'>) {
  return `${dayOf(n)}${n.time ? ` ${timeOf(n)}` : ''}`
}
/** Its two halves: "2026/11/10" and "at 12:00 PM" (empty without a time). */
export const dayOf = (n: Pick<Note, 'date'>) => n.date.replace(/-/g, '/')
export const timeOf = (n: Pick<Note, 'time'>) => (n.time ? `at ${clock(n.time)}` : '')

/** The same, spelled out for screen readers: "November 10, 2026 at 12:00 PM". */
export function spokenDate(n: Pick<Note, 'date' | 'time'>) {
  const [y, m, d] = n.date.split('-').map(Number) as [number, number, number]
  return `${MONTHS[m - 1]} ${d}, ${y}${n.time ? ` at ${clock(n.time)}` : ''}`
}

/** For <time datetime>: "2026-11-10" or "2026-11-10T12:00". */
export const machineDate = (n: Pick<Note, 'date' | 'time'>) => (n.time ? `${n.date}T${n.time}` : n.date)

/**
 * Whether a post gets the ember pin: dated within the last NEW_DAYS days of the visitor's today.
 * Worked out in the browser, so a post stops being new on schedule without a redeploy.
 */
export function isNew(date: string, today = new Date()) {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number]
  const posted = Date.UTC(y, m - 1, d)
  const now = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())
  const days = (now - posted) / 86400000
  return days >= 0 && days < NEW_DAYS
}

/** A small hash of the slug, so each note keeps the same tilt and flutter on every visit. */
export function seedOf(slug: string) {
  let h = 2166136261
  for (let i = 0; i < slug.length; i++) {
    h ^= slug.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return (h >>> 0) / 4294967295
}

/** Resting tilt between −3° and +3°. */
export const tiltOf = (slug: string) => Math.round((seedOf(slug) * 6 - 3) * 10) / 10

/** The note a URL hash names (#notes/first-week-at-rbc), or -1. */
export function noteFromHash(hash = location.hash) {
  const m = decodeURIComponent(hash).match(/^#notes\/([a-z0-9-]+)$/)
  return m ? notes.findIndex((n) => n.slug === m[1]) : -1
}

/** Show a note in the address bar (or clear it), without adding history entries. */
export function setNoteHash(slug: string | null) {
  history.replaceState(history.state, '', `${location.pathname}${location.search}${slug ? `#notes/${slug}` : ''}`)
}
