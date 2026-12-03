<script setup lang="ts">
import { animate, createTimeline, utils } from 'animejs'
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { state } from '~/core/state'
import { flyToProgress, getScroll } from '~/core/scroll'
import { NOTES_REST, T } from '~/core/timeline'
import { soundscape } from '~/core/audio'
import { formatDate, isNew, machineDate, noteFromHash, notes, setNoteHash, spokenDate, tiltOf } from '~/data/notes'
import { getBoard, notesUi, registerNoteOpener } from '~/composables/useNotes'
import { ui, useFrame } from '~/composables/useStory'

// The reading sheet. Clicking a note pops its pin out and drops it, then the note unpins, floats
// forward, straightens and grows into this sheet: the same yellow paper. The scene behind dims
// and blurs (the case study's backdrop: World's blur passes via state.backdrop, and the HTML by
// the fire follows in AboutSection). Closing runs it back: the sheet shrinks onto its spot on the
// board and the pin presses back in. On phones it's a near-full-height sheet: swipe sideways
// between notes, and swipe down to close.

const n = notes.length
const root = ref<HTMLElement | null>(null)
const drag = ref<HTMLElement | null>(null)
const paper = ref<HTMLElement | null>(null)
const inner = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
const closeBtn = ref<HTMLButtonElement | null>(null)
const pinFly = ref<HTMLElement | null>(null)
const sheet = ref(false)
/** The note is enlarged to fill the whole page (the button in its top-left corner). */
const full = ref(false)
const announce = ref('')
const pinEmber = ref(false)
let busy = false

const note = computed(() => notes[Math.max(0, notesUi.index)]!)
const newer = computed(() => (notesUi.index > 0 ? notes[notesUi.index - 1] : undefined))
const older = computed(() => (notesUi.index >= 0 && notesUi.index < n - 1 ? notes[notesUi.index + 1] : undefined))

/** The note's square on the board (its slot: the note itself is tilted) and its pin. */
function boardSpot(i: number) {
  const b = getBoard()
  const slot = b?.note(i)
  const pin = b?.pin(i)
  return { slot: slot?.getBoundingClientRect() ?? null, pin: pin?.getBoundingClientRect() ?? null, pinEl: pin ?? null }
}

/** Where the paper sits on the board, as a transform from its open position. */
function folded(i: number) {
  const el = paper.value
  const spot = boardSpot(i).slot
  if (!el || !spot) return null
  const r = el.getBoundingClientRect()
  return {
    translateX: spot.left + spot.width / 2 - (r.left + r.width / 2),
    translateY: spot.top + spot.height / 2 - (r.top + r.height / 2),
    scaleX: spot.width / r.width,
    scaleY: spot.height / r.height,
    rotate: tiltOf(notes[i]!.slug),
  }
}
const FLAT = { translateX: 0, translateY: 0, scaleX: 1, scaleY: 1, rotate: 0 }

/** `enlarged`: open straight into the whole-page view (a note link, rather than a click on the board). */
async function open(i: number, enlarged = false) {
  if (busy || notesUi.index >= 0 || !notes[i]) return
  busy = true
  const { pin, pinEl } = boardSpot(i)
  full.value = enlarged
  notesUi.index = i
  ui.noteOpen = true
  state.backdrop = 1
  getScroll()?.stop()
  setNoteHash(notes[i]!.slug)
  soundscape.rustle()
  announce.value = ''
  pinEmber.value = isNew(notes[i]!.date)
  await nextTick()
  const el = paper.value, body = inner.value
  if (!el || !body) {
    busy = false
    return
  }
  if (ui.reduced) {
    notesUi.away = i
    closeBtn.value?.focus({ preventScroll: true })
    await animate(el, { opacity: [0, 1], duration: 200, ease: 'linear' }).then(() => {})
    busy = false
    return
  }
  const from = folded(i)
  utils.set(body, { opacity: 0 })
  if (from) utils.set(el, from)
  notesUi.away = i
  closeBtn.value?.focus({ preventScroll: true })

  // the pin pops out with a little bounce, then drops out of frame
  const fly = pinFly.value
  if (fly && pin && pinEl) {
    Object.assign(fly.style, { left: `${pin.left}px`, top: `${pin.top}px`, width: `${pin.width}px`, height: `${pin.height}px`, opacity: '1' })
    createTimeline()
      .add(fly, { translateY: [0, -9], scale: [1, 1.3], duration: 150, ease: 'outQuad' })
      .add(fly, { translateY: [-9, innerHeight - pin.top + 60], translateX: (Math.random() - 0.5) * 60, rotate: 220, scale: 1, duration: 620, ease: 'inQuad' })
      .add(fly, { opacity: 0, duration: 1 })
  }
  // then the note floats forward, straightens and grows into the sheet
  await animate(el, {
    ...FLAT,
    duration: 620,
    delay: 140,
    ease: 'outQuart',
  }).then(() => {})
  await animate(body, { opacity: [0, 1], duration: 220, ease: 'outQuad' }).then(() => {})
  busy = false
}

async function close() {
  if (busy || notesUi.index < 0) return
  busy = true
  const i = notesUi.index
  state.backdrop = 0
  soundscape.paper(false)
  const b = getBoard()
  b?.reveal(i, false)
  const el = paper.value, body = inner.value
  if (ui.reduced || !el || !body) {
    if (el) await animate(el, { opacity: [1, 0], duration: 180, ease: 'linear' }).then(() => {})
    finish(i)
    return
  }
  await animate(body, { opacity: 0, duration: 120, ease: 'linear' }).then(() => {})
  const to = folded(i)
  if (to) await animate(el, { ...to, duration: 440, ease: 'inQuart' }).then(() => {})
  // back on the board: the note reappears and its pin presses back in
  const pin = b?.pin(i)
  if (pin) utils.set(pin, { opacity: 0 })
  finish(i)
  if (pin) {
    await animate(pin, { translateY: [-24, 0], scale: [1.5, 1], opacity: [0, 1], duration: 200, ease: 'inQuad' }).then(() => {})
    soundscape.pin()
    animate(pin, { scale: [0.82, 1], duration: 220, ease: 'outBack(2.4)' })
  }
}

/** Enlarge the note to the whole page, or shrink it back: the paper grows (or shrinks) into place. */
async function toggleFull() {
  const el = paper.value
  if (!el || busy) return
  const before = el.getBoundingClientRect()
  full.value = !full.value
  await nextTick()
  if (ui.reduced) return
  const after = el.getBoundingClientRect()
  animate(el, {
    translateX: [before.left + before.width / 2 - (after.left + after.width / 2), 0],
    translateY: [before.top + before.height / 2 - (after.top + after.height / 2), 0],
    scaleX: [before.width / after.width, 1],
    scaleY: [before.height / after.height, 1],
    duration: 380,
    ease: 'outQuart',
  })
}

function finish(i: number) {
  full.value = false
  notesUi.away = -1
  notesUi.index = -1
  ui.noteOpen = false
  state.backdrop = 0
  getScroll()?.start()
  setNoteHash(null)
  getBoard()?.note(i)?.querySelector<HTMLElement>('.note')?.focus({ preventScroll: true })
  busy = false
}

/** Newer (−1, toward the board's left end) or older (+1). Doesn't wrap: the board has ends. */
function step(dir: number, to?: number) {
  if (notesUi.index < 0 || busy) return
  const j = to ?? notesUi.index + dir
  if (j < 0 || j >= n || j === notesUi.index) return
  notesUi.index = j
  notesUi.away = j
  // the board behind moves so this note is in place when the sheet closes
  getBoard()?.reveal(j, true)
  setNoteHash(notes[j]!.slug)
  soundscape.flick(dir < 0 ? -1 : 1)
  scroller.value?.scrollTo({ top: 0 })
  announce.value = `Note ${j + 1} of ${n}: ${notes[j]!.title}, ${spokenDate(notes[j]!)}`
}

// ---------------------------------------------------------------- keys, focus and gestures

function onKey(e: KeyboardEvent) {
  if (notesUi.index < 0) return
  if (e.key === 'Escape') {
    e.preventDefault()
    void close()
  } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    e.preventDefault()
    step(e.key === 'ArrowLeft' ? -1 : 1)
  } else if (e.key === 'Tab' && paper.value) {
    const f = [...paper.value.querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]')].filter((x) => !x.hasAttribute('disabled'))
    if (!f.length) return
    const first = f[0]!, last = f[f.length - 1]!
    if (!paper.value.contains(document.activeElement)) {
      e.preventDefault()
      ;(e.shiftKey ? last : first).focus()
    } else if (e.shiftKey && document.activeElement === first) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }
}

// phones: swipe sideways between notes
let sx = 0, sy = 0, swiping = false
function swipeStart(e: PointerEvent) {
  swiping = e.pointerType !== 'mouse'
  sx = e.clientX
  sy = e.clientY
}
function swipeEnd(e: PointerEvent) {
  if (!swiping) return
  swiping = false
  const dx = e.clientX - sx, dy = e.clientY - sy
  if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1)
}

// phones: drag the sheet down to close it (from its top bar, or from the text when it's scrolled to the top)
let ty = 0, tx = 0, pulling = false, armed = false, pull = 0
function touchStart(e: TouchEvent) {
  if (!sheet.value) return
  const t = e.touches[0]!
  tx = t.clientX
  ty = t.clientY
  armed = !!(e.target as HTMLElement).closest('.ns-bar') || (scroller.value?.scrollTop ?? 0) <= 0
  pulling = false
  pull = 0
}
function touchMove(e: TouchEvent) {
  if (!armed) return
  const t = e.touches[0]!
  const dy = t.clientY - ty, dx = t.clientX - tx
  if (!pulling && dy > 8 && dy > Math.abs(dx)) pulling = true
  if (!pulling) return
  e.preventDefault()
  pull = Math.max(0, dy)
  if (drag.value) drag.value.style.transform = `translateY(${pull}px)`
}
function touchEnd() {
  if (!pulling) return
  pulling = armed = false
  const el = drag.value
  if (!el) return
  if (pull > 110) {
    el.style.transform = ''
    void close()
  } else animate(el, { translateY: [pull, 0], duration: 260, ease: 'outQuad' })
}

// ---------------------------------------------------------------- deep links

/** A note waiting to open (from a link) opens once the board is on screen and the camera has settled. */
let settle = 0
useFrame(() => {
  const i = notesUi.pending
  if (i < 0 || busy) return
  if (notesUi.index >= 0) {
    notesUi.pending = -1
    step(i > notesUi.index ? 1 : -1, i)
    return
  }
  const b = getBoard()
  const holding = state.p > T.about[1] && state.p < T.about[2]
  if (!b || !holding || !b.visible()) {
    settle = 0
    return
  }
  if (settle === 0) b.reveal(i, false)
  // a few frames for the row to land and the column to settle before measuring the note
  if (++settle < 8) return
  settle = 0
  notesUi.pending = -1
  // someone followed a link to this note: it opens enlarged, to read
  void open(i, true)
})

function onHash() {
  const i = noteFromHash()
  if (i < 0) {
    if (notesUi.index >= 0) void close()
    return
  }
  if (i === notesUi.index) return
  // a note link while another note is open: switch to it, enlarged
  if (notesUi.index >= 0) full.value = true
  notesUi.pending = i
  if (notesUi.index < 0) flyToProgress(NOTES_REST, ui.reduced)
}

let mq: MediaQueryList | null = null
const onMq = () => (sheet.value = !!mq?.matches)
onMounted(() => {
  registerNoteOpener((i) => void open(i))
  addEventListener('hashchange', onHash)
  addEventListener('keydown', onKey)
  mq = matchMedia('(max-width: 640px)')
  onMq()
  mq.addEventListener('change', onMq)
})
onBeforeUnmount(() => {
  registerNoteOpener(null)
  removeEventListener('hashchange', onHash)
  removeEventListener('keydown', onKey)
  mq?.removeEventListener('change', onMq)
})
</script>

<template>
  <div v-if="notesUi.index >= 0" ref="root" class="ns" :class="{ sheet, full }">
    <div class="ns-backdrop" aria-hidden="true" @click="close" />
    <span ref="pinFly" class="ns-pin" :class="{ ember: pinEmber }" aria-hidden="true" />
    <div ref="drag" class="ns-drag" @touchstart="touchStart" @touchmove="touchMove" @touchend="touchEnd" @touchcancel="touchEnd">
      <section ref="paper" class="ns-paper" role="dialog" aria-modal="true" aria-labelledby="ns-title">
        <div ref="inner" class="ns-inner">
          <header class="ns-bar">
            <span v-if="sheet" class="ns-grip" aria-hidden="true" />
            <button type="button" class="ns-icon" :aria-label="full ? 'Shrink note' : 'Enlarge note to the whole page'" :aria-pressed="full" @click="toggleFull">
              <svg v-if="!full" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-6.5 6.5M4 20l6.5-6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>
              <svg v-else viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 10.5h-6v-6M4.5 13.5h6v6M13.5 10.5 20 4M10.5 13.5 4 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </button>
            <button ref="closeBtn" type="button" class="ns-icon ns-close" aria-label="Close note" @click="close">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" /></svg>
            </button>
          </header>

          <div ref="scroller" class="ns-scroll" data-lenis-prevent @pointerdown="swipeStart" @pointerup="swipeEnd" @pointercancel="swiping = false">
            <Transition name="ns-swap" mode="out-in">
              <article :key="note.slug" class="ns-body">
                <time class="ns-date" :datetime="machineDate(note)">{{ formatDate(note) }}</time>
                <h2 id="ns-title" class="ns-title">{{ note.title }}</h2>
                <!-- rendered from the post's Markdown at build time (modules/notes.ts); raw HTML in a post shows as text -->
                <div class="ns-text" v-html="note.html" />
              </article>
            </Transition>
          </div>

          <footer class="ns-foot">
            <button type="button" class="ns-step" :disabled="!newer" :aria-label="newer ? `Newer note: ${newer.title}` : 'No newer notes'" @click="step(-1)">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.8 2.6 18.8 5.6 12.4 12 18.8 18.4 15.8 21.4 6.4 12Z" fill="currentColor" /></svg>
              Newer note
            </button>
            <button type="button" class="ns-step" :disabled="!older" :aria-label="older ? `Older note: ${older.title}` : 'No older notes'" @click="step(1)">
              Older note
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 2.6 5.2 5.6 11.6 12 5.2 18.4 8.2 21.4 17.6 12Z" fill="currentColor" /></svg>
            </button>
          </footer>
        </div>
        <p class="sr-only" aria-live="polite">{{ announce }}</p>
      </section>
    </div>
  </div>
</template>

<style scoped>
.ns {
  position: fixed;
  inset: 0;
  z-index: 30;
  display: grid;
  place-items: center;
  padding: 16px;
  color: #33260f;
}
/* the dimming and blur happen in the world (and the HTML by the fire); this only catches clicks */
.ns-backdrop {
  position: absolute;
  inset: 0;
}
.ns-pin {
  position: fixed;
  z-index: 2;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #e9a596 0 12%, #b4513f 38%, #8a3326 78%, #62211a);
  box-shadow: 0 2px 2px rgba(0, 0, 0, 0.45);
  opacity: 0;
  pointer-events: none;
}
.ns-pin.ember {
  background: radial-gradient(circle at 38% 32%, #fff0c0 0 10%, #ffb14a 30%, #e8601a 62%, #9a2c08);
  box-shadow: 0 0 12px 3px rgba(255, 110, 25, 0.7);
}
.ns-drag {
  position: relative;
  width: min(680px, 100%);
  max-height: min(86dvh, 860px);
  display: flex;
}
/* the same yellow sticky-note paper, grown into a reading sheet */
.ns-paper {
  position: relative;
  display: flex;
  width: 100%;
  max-height: inherit;
  border-radius: 1px;
  background:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.45 0 0 0 0 0.36 0 0 0 0 0.1 0 0 0 0.45 0'/%3E%3C/filter%3E%3Crect width='160' height='160' filter='url(%23g)' opacity='0.28'/%3E%3C/svg%3E"),
    radial-gradient(ellipse at 50% 25%, rgba(255, 252, 220, 0.5), transparent 70%),
    linear-gradient(178deg, #fbe98b, #f3d860 65%, #ecce55);
  box-shadow:
    0 2px 4px rgba(0, 0, 0, 0.3),
    0 26px 60px rgba(0, 0, 0, 0.5),
    0 0 70px rgba(255, 170, 60, 0.18);
  transform-origin: 50% 50%;
}
/* a slight curl at the bottom-right corner, with its shadow */
.ns-paper::after {
  content: '';
  position: absolute;
  right: 0;
  bottom: 0;
  width: clamp(70px, 16%, 120px);
  height: clamp(44px, 9%, 70px);
  background: linear-gradient(142deg, transparent 46%, rgba(110, 80, 10, 0.18) 72%, rgba(255, 250, 215, 0.65));
  border-top-left-radius: 75% 95%;
  box-shadow: -6px -4px 10px -6px rgba(60, 40, 0, 0.3);
  pointer-events: none;
}
.ns-inner {
  /* above the corner curl */
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  width: 100%;
  min-height: 0;
}
.ns-bar {
  position: relative;
  display: flex;
  /* enlarge on the left, close on the right */
  justify-content: space-between;
  padding: 0.7rem 0.8rem 0;
  flex: none;
}
.ns-icon {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  padding: 0;
  border: 0;
  border-radius: 2px;
  background: rgba(255, 246, 200, 0.8);
  box-shadow: 0 1px 3px rgba(60, 40, 0, 0.3);
  color: #4a3b20;
  cursor: pointer;
  transition: background 0.2s ease;
}
.ns-icon:hover {
  background: #fff8d6;
}
.ns-icon svg {
  width: 18px;
  height: 18px;
}
.ns-scroll {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  touch-action: pan-y;
  padding: 0 clamp(1.3rem, 5vw, 3rem) 1.6rem;
}
.ns-body {
  /* about 60–70 characters a line */
  max-width: 34rem;
  margin: 0 auto;
}
.ns-date {
  display: block;
  font-style: italic;
  font-size: 0.9rem;
  color: #6b5320;
  font-variant-numeric: tabular-nums;
}
.ns-title {
  margin: 0.2rem 0 1rem;
  font-family: var(--font-display);
  font-weight: 700;
  font-size: clamp(1.6rem, 3.6vw, 2.2rem);
  line-height: 1.12;
  color: #2a1d0a;
  text-wrap: balance;
}
.ns-text {
  font-size: clamp(1.05rem, 1.5vw, 1.14rem);
  line-height: 1.68;
}
.ns-text :deep(p),
.ns-text :deep(ul),
.ns-text :deep(ol),
.ns-text :deep(blockquote) {
  margin: 0 0 1em;
}
.ns-text :deep(h3),
.ns-text :deep(h4),
.ns-text :deep(h5),
.ns-text :deep(h6) {
  margin: 1.5em 0 0.45em;
  font-family: var(--font-display);
  font-weight: 700;
  line-height: 1.2;
  color: #2a1d0a;
}
.ns-text :deep(h3) {
  font-size: 1.3rem;
}
.ns-text :deep(h4),
.ns-text :deep(h5),
.ns-text :deep(h6) {
  font-size: 1.1rem;
}
.ns-text :deep(ul),
.ns-text :deep(ol) {
  padding-left: 1.4em;
}
.ns-text :deep(li) {
  margin: 0.25em 0;
}
.ns-text :deep(li::marker) {
  color: #8a3326;
}
.ns-text :deep(blockquote) {
  padding: 0.1em 0 0.1em 1em;
  border-left: 3px solid rgba(138, 51, 38, 0.55);
  font-style: italic;
  color: #4a3a1c;
}
.ns-text :deep(a) {
  color: #8a3326;
  text-decoration-thickness: 1px;
  text-underline-offset: 0.18em;
}
.ns-text :deep(a:hover) {
  color: #6a2219;
}
.ns-text :deep(strong) {
  font-weight: 700;
  color: #2a1d0a;
}
.ns-text :deep(hr) {
  border: 0;
  border-top: 1px solid rgba(90, 64, 20, 0.3);
  margin: 1.6em 0;
}
.ns-text :deep(code) {
  font-size: 0.92em;
  padding: 0.05em 0.3em;
  background: rgba(120, 90, 10, 0.12);
  border-radius: 2px;
}
.ns-text :deep(> :last-child) {
  margin-bottom: 0;
}
.ns-foot {
  display: flex;
  justify-content: space-between;
  gap: 0.8rem;
  padding: 0.7rem clamp(1rem, 4vw, 2.2rem) 1rem;
  border-top: 1px solid rgba(90, 64, 20, 0.18);
  flex: none;
}
.ns-step {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 40px;
  padding: 0.4rem 0.85rem;
  border: 0;
  border-radius: 2px;
  background: rgba(255, 246, 200, 0.8);
  box-shadow: 0 1px 3px rgba(60, 40, 0, 0.3);
  color: #4a3b20;
  font: inherit;
  font-style: italic;
  font-size: 0.98rem;
  cursor: pointer;
  transition: background 0.2s ease, opacity 0.2s ease;
}
.ns-step:hover:not(:disabled) {
  background: #fff8d6;
}
.ns-step:disabled {
  opacity: 0.35;
  cursor: default;
  box-shadow: none;
}
.ns-step svg {
  width: 15px;
  height: 15px;
}

/* moving between notes: the text cross-fades */
.ns-swap-enter-active,
.ns-swap-leave-active {
  transition: opacity 0.2s ease;
}
.ns-swap-enter-from,
.ns-swap-leave-to {
  opacity: 0;
}

/* phones: a near-full-height sheet */
.ns.sheet {
  place-items: end center;
  padding: 0;
}
.ns.sheet .ns-drag {
  width: 100%;
  max-height: none;
  height: calc(100svh - max(36px, env(safe-area-inset-top)));
}
.ns.sheet .ns-paper {
  border-radius: 14px 14px 0 0;
}
.ns.sheet .ns-bar {
  padding-top: 1.1rem;
  touch-action: none;
}
.ns-grip {
  position: absolute;
  top: 0.45rem;
  left: 50%;
  width: 44px;
  height: 4px;
  margin-left: -22px;
  border-radius: 2px;
  background: rgba(90, 64, 20, 0.35);
}
.ns.sheet .ns-foot {
  padding-bottom: max(1rem, env(safe-area-inset-bottom));
}

/* enlarged: the note fills the whole page; the text grows a little but keeps a comfortable line length */
.ns.full {
  place-items: stretch;
  padding: 0;
}
.ns.full .ns-drag,
.ns.sheet.full .ns-drag {
  width: 100%;
  height: 100dvh;
  max-height: none;
}
.ns.full .ns-paper {
  border-radius: 0;
}
.ns.full .ns-bar {
  padding: max(0.9rem, env(safe-area-inset-top)) max(1rem, env(safe-area-inset-right)) 0 max(1rem, env(safe-area-inset-left));
}
.ns.full .ns-body {
  /* the empty space either side of a 40rem column, 25% narrower: the text runs wider */
  max-width: calc(40rem + (100vw - 40rem) * 0.25);
}
.ns.full .ns-title {
  font-size: clamp(1.8rem, 4.2vw, 2.8rem);
}
.ns.full .ns-text {
  font-size: clamp(1.1rem, 1.7vw, 1.28rem);
}
.ns.full .ns-foot {
  justify-content: center;
  gap: clamp(1rem, 12vw, 14rem);
  padding-bottom: max(1rem, env(safe-area-inset-bottom));
}

@media (prefers-reduced-motion: reduce) {
  .ns-swap-enter-active,
  .ns-swap-leave-active {
    transition: none;
  }
}
</style>
