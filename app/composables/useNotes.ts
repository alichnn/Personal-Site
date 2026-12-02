import { reactive } from 'vue'

/**
 * The notes board and the reading sheet share this. `index` is the note open in the sheet (-1 when
 * closed); `away` is the note lifted off the board while the sheet is up (its spot on the board
 * stays empty, and its pin is out); `pending` is a note waiting to open as soon as the board is
 * on screen (a #notes/<slug> link on arrival, or a hash change).
 */
export const notesUi = reactive({ index: -1, away: -1, pending: -1 })

/** What the sheet needs from the board: where each note and pin is, and a way to bring one into view. */
export interface BoardApi {
  note(i: number): HTMLElement | null
  pin(i: number): HTMLElement | null
  /** Scroll the board sideways so note `i` is fully in view. */
  reveal(i: number, smooth: boolean): void
  /** The board is laid out and on screen. */
  visible(): boolean
}

let board: BoardApi | null = null
let opener: ((i: number) => void) | null = null

export const registerBoard = (api: BoardApi | null) => (board = api)
export const getBoard = () => board

/** NoteSheet registers how to open; the notes on the board call openNote. */
export function registerNoteOpener(fn: typeof opener) {
  opener = fn
}
export function openNote(i: number) {
  opener?.(i)
}
