<script setup lang="ts">
import { animate } from 'animejs'
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { state } from '~/core/state'
import { damp } from '~/core/timeline'
import { dayOf, isNew, machineDate, notes, seedOf, spokenDate, tiltOf, timeOf } from '~/data/notes'
import { notesUi, openNote, registerBoard } from '~/composables/useNotes'
import { lightFrom } from '~/composables/useFirelight'
import { ui, useFrame } from '~/composables/useStory'

// The notes board: a cork board in a wooden frame on an easel by the fire, with one yellow
// sticky note per post. The row scrolls sideways inside the board when there are more notes than
// fit (drag, trackpad, shift + wheel, swipe, or the edge arrows). A plain vertical wheel or swipe
// still scrolls the page: Lenis leaves sideways gestures here to the browser
// (data-lenis-prevent-horizontal), and vertical ones carry on to the story.
// Opening a note is NoteSheet.vue's job; this file only lays the board out and keeps it alive.

const emit = defineEmits<{ engage: [on: boolean] }>()

const wrap = ref<HTMLElement | null>(null)
const board = ref<HTMLElement | null>(null)
const scroller = ref<HTMLElement | null>(null)
const slots = ref<HTMLElement[]>([])
const more = reactive({ left: false, right: false })
const today = new Date()
const fresh = notes.map((n) => isNew(n.date, today))
const tilts = notes.map((n) => tiltOf(n.slug))
const seeds = notes.map((n) => seedOf(n.slug) * 97)
/** Per-note: how lifted it is by hover or focus (0..1), eased. */
const held = notes.map(() => 0)
const holding = notes.map(() => false)

/**
 * What's left of earlier notes: the pinned top strip of an old sticky note or card, its lower part torn
 * away. The top and sides are the paper's straight edges; the bottom is an uneven tear. Each tear is
 * drawn from a fixed seed, so the board looks the same on every visit.
 */
function torn(seed: number, w: number, h: number) {
  let x = seed * 9301 + 49297
  const rand = () => ((x = (x * 9301 + 49297) % 233280) / 233280)
  // the tear's broad sweep: a few heights across the strip, eased between
  const knots = Array.from({ length: 5 }, () => h * (0.45 + rand() * 0.5))
  const sweep = (px: number) => {
    const f = (px / w) * (knots.length - 1)
    const i = Math.min(knots.length - 2, Math.floor(f)), t = f - i
    const e = t * t * (3 - 2 * t)
    return knots[i]! + (knots[i + 1]! - knots[i]!) * e
  }
  // then fine, uneven fibres along it, right to left
  const pts: [number, number][] = []
  for (let px = w; px > 0; px -= 1.5 + rand() * 3) {
    const jag = (rand() - 0.5) * 2.4 + (rand() < 0.12 ? (rand() - 0.3) * 4 : 0)
    pts.push([px, Math.min(h, Math.max(h * 0.3, sweep(px) + jag))])
  }
  pts.push([0, Math.min(h, Math.max(h * 0.3, sweep(0)))])
  const tear = pts.map(([a, b]) => `${a.toFixed(1)} ${b.toFixed(1)}`).join(' L ')
  return { d: `M 0 0 L ${w} 0 L ${tear} Z`, edge: `M ${tear}` }
}

// the two in view step down and to the right beneath the tape label; the third hides behind the notes
const SCRAPS = [
  { seed: 3, w: 80, h: 28, left: '63%', top: '33%', rotate: -3, paper: '#bda75c' },
  { seed: 11, w: 66, h: 24, left: '79%', top: '63%', rotate: 4, paper: '#b4a98f' },
  { seed: 7, w: 72, h: 22, left: '31%', top: '72%', rotate: 2, paper: '#c0aa62' },
].map((sc) => ({ ...sc, ...torn(sc.seed, sc.w, sc.h) }))

const label = (i: number) => {
  const n = notes[i]!
  return `Open note: ${n.title}, ${spokenDate(n)}${fresh[i] ? '. New' : ''}`
}

const paperOf = (i: number) => slots.value[i]?.querySelector<HTMLElement>('.note-paper') ?? null
const pinOf = (i: number) => slots.value[i]?.querySelector<HTMLElement>('.pin') ?? null

// ---------------------------------------------------------------- sideways scrolling

function edges() {
  const s = scroller.value
  if (!s) return
  more.left = s.scrollLeft > 4
  more.right = s.scrollLeft < s.scrollWidth - s.clientWidth - 4
}

/** Every resting position the row can snap to (each note's left edge at the padding). */
function stops() {
  const s = scroller.value
  if (!s) return [0]
  const pad = parseFloat(getComputedStyle(s).scrollPaddingLeft) || 0
  const max = s.scrollWidth - s.clientWidth
  return [...new Set(slots.value.map((el) => Math.round(Math.min(max, Math.max(0, el.offsetLeft - pad)))))].sort((a, b) => a - b)
}

/** Bring note `i` fully into view, moving the row as little as possible. */
function reveal(i: number, smooth: boolean) {
  const s = scroller.value, el = slots.value[i]
  if (!s || !el) return
  const padL = parseFloat(getComputedStyle(s).scrollPaddingLeft) || 0
  const padR = parseFloat(getComputedStyle(s).scrollPaddingRight) || 0
  const fits = (at: number) => el.offsetLeft >= at + padL - 1 && el.offsetLeft + el.offsetWidth <= at + s.clientWidth - padR + 1
  if (fits(s.scrollLeft)) return
  const options = stops().filter(fits)
  const to = options.length ? options.reduce((a, b) => (Math.abs(b - s.scrollLeft) < Math.abs(a - s.scrollLeft) ? b : a)) : el.offsetLeft - padL
  s.scrollTo({ left: to, behavior: smooth && !ui.reduced ? 'smooth' : 'instant' })
}

/** The edge arrows: about a board's width of notes at a time. */
function page(dir: number) {
  const s = scroller.value
  if (!s) return
  const note = slots.value[0]?.offsetWidth ?? 120
  s.scrollBy({ left: dir * Math.max(note, s.clientWidth - note), behavior: ui.reduced ? 'instant' : 'smooth' })
}

/** Shift + a mouse wheel moves the row (trackpads and tilt wheels already arrive sideways). */
function onWheel(e: WheelEvent) {
  const s = scroller.value
  if (!s || !e.shiftKey || Math.abs(e.deltaY) <= Math.abs(e.deltaX) || s.scrollWidth <= s.clientWidth) return
  e.preventDefault()
  ;(e as WheelEvent & { lenisStopPropagation?: boolean }).lenisStopPropagation = true
  s.scrollBy({ left: e.deltaY, behavior: 'instant' })
}

// drag with the mouse (touch already scrolls natively)
let drag: { x: number; left: number; id: number; moved: boolean } | null = null
let swallowClick = false
function dragStart(e: PointerEvent) {
  const s = scroller.value
  if (!s || e.pointerType !== 'mouse' || e.button !== 0 || s.scrollWidth <= s.clientWidth) return
  drag = { x: e.clientX, left: s.scrollLeft, id: e.pointerId, moved: false }
}
function dragMove(e: PointerEvent) {
  const s = scroller.value
  if (!drag || !s || e.pointerId !== drag.id) return
  const dx = e.clientX - drag.x
  if (!drag.moved && Math.abs(dx) > 5) {
    drag.moved = true
    s.classList.add('dragging')
    try {
      s.setPointerCapture(e.pointerId)
    } catch {
      // the pointer is already gone
    }
  }
  if (drag.moved) s.scrollLeft = drag.left - dx
}
function dragEnd(e: PointerEvent) {
  const s = scroller.value
  if (!drag || !s || e.pointerId !== drag.id) return
  const moved = drag.moved
  drag = null
  if (!moved) return
  swallowClick = true
  setTimeout(() => (swallowClick = false), 0)
  // settle on the nearest note, then hand snapping back to the browser
  const at = s.scrollLeft
  const to = stops().reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a))
  s.scrollTo({ left: to, behavior: ui.reduced ? 'instant' : 'smooth' })
  setTimeout(() => s.classList.remove('dragging'), ui.reduced ? 0 : 380)
}
function onClickCapture(e: MouseEvent) {
  if (!swallowClick) return
  e.preventDefault()
  e.stopPropagation()
}

// ---------------------------------------------------------------- notes

function hold(i: number, on: boolean) {
  holding[i] = on
  emit('engage', holding.some(Boolean))
}

function onFocus(i: number) {
  hold(i, true)
  reveal(i, true)
}

function open(i: number) {
  holding.fill(false)
  emit('engage', false)
  openNote(i)
}

/** Smooth 1D value noise in 0..1, so the flutter never settles into a regular wave. */
function noise(x: number) {
  const i = Math.floor(x), f = x - i
  const h = (n: number) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
    return s - Math.floor(s)
  }
  const u = f * f * (3 - 2 * f)
  return h(i) + (h(i + 1) - h(i)) * u
}

/** Tiny sparks off the ember pins, now and then. */
function spark(i: number) {
  const slot = slots.value[i], pin = pinOf(i)
  if (!slot || !pin) return
  const sr = slot.getBoundingClientRect(), pr = pin.getBoundingClientRect()
  const e = document.createElement('span')
  e.className = 'spark'
  e.style.left = `${pr.left - sr.left + pr.width / 2}px`
  e.style.top = `${pr.top - sr.top + pr.height / 2}px`
  slot.appendChild(e)
  animate(e, {
    // short hops: the row clips just above the pins
    translateY: [0, -12 - Math.random() * 10],
    translateX: [0, (Math.random() - 0.5) * 16],
    opacity: [1, 0],
    scale: [1, 0.3],
    duration: 700 + Math.random() * 500,
    ease: 'outQuad',
    onComplete: () => e.remove(),
  })
}

function onBoard() {
  const el = board.value
  if (!el || !el.closest('.block.is-live')) return false
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.bottom > 0 && r.top < innerHeight
}

useFrame(() => {
  const el = board.value
  if (!el || !onBoard()) return
  const t = state.time, dt = state.dt
  const motion = !ui.reduced
  // read every box first, then write, so the browser lays the page out once per frame
  const boardRect = el.getBoundingClientRect()
  const papers = notes.map((_, i) => paperOf(i))
  const rects = papers.map((p) => p?.getBoundingClientRect())
  lightFrom(el, boardRect)
  const reach = Math.max(420, innerWidth * 0.7)
  papers.forEach((p, i) => {
    const r = rects[i]
    if (!p || !r) return
    const dist = lightFrom(p, r)
    held[i] = damp(held[i]!, holding[i] ? 1 : 0, 10, dt)
    if (!motion || notesUi.away === i) {
      p.style.transform = ''
      return
    }
    // paper in rising warm air: closer to the fire, the more its free bottom edge lifts
    const near = Math.min(1, Math.max(0.12, 1.1 - dist / reach)) ** 1.3
    const s = near * (0.75 + 0.3 * state.fireFlicker) * (1 - held[i]!)
    const x = t * 0.55 + seeds[i]!
    const lift = noise(x) * 0.7 + noise(x * 2.3 + 17) * 0.3
    const sway = noise(x * 0.8 + 41) - 0.5
    p.style.transform = `perspective(520px) rotateX(${(s * (1.5 + 13 * lift)).toFixed(2)}deg) skewX(${(s * 3 * sway).toFixed(2)}deg)`
  })
  if (motion && notesUi.index < 0) {
    fresh.forEach((f, i) => {
      if (f && Math.random() < dt * 0.3) spark(i)
    })
  }
})

onMounted(() => {
  registerBoard({
    note: (i) => slots.value[i] ?? null,
    pin: pinOf,
    reveal,
    visible: onBoard,
  })
  edges()
  addEventListener('resize', edges)
  scroller.value?.addEventListener('wheel', onWheel, { passive: false })
})
onBeforeUnmount(() => {
  registerBoard(null)
  removeEventListener('resize', edges)
  scroller.value?.removeEventListener('wheel', onWheel)
})
</script>

<template>
  <div ref="wrap" class="board-wrap">
    <!-- the easel: two splayed wooden legs behind the board, reaching down behind the polaroids -->
    <span class="leg left" aria-hidden="true" />
    <span class="leg right" aria-hidden="true" />
    <section ref="board" class="board" aria-labelledby="notes-heading">
      <h3 id="notes-heading" class="sr-only">Notes</h3>
      <div class="cork" :class="{ 'more-left': more.left, 'more-right': more.right }">
        <!-- a board that's been used for a while: sun-faded patches and torn-off corners of earlier notes -->
        <span class="cork-wear" aria-hidden="true" />
        <!-- a strip of masking tape stuck on the cork, labelled in marker -->
        <span class="tape" aria-hidden="true">thoughts from notes app</span>
        <svg
          v-for="sc in SCRAPS"
          :key="sc.seed"
          class="scrap"
          :viewBox="`0 0 ${sc.w} ${sc.h}`"
          :width="sc.w"
          :height="sc.h"
          :style="{ left: sc.left, top: sc.top, rotate: `${sc.rotate}deg` }"
          aria-hidden="true"
        >
          <defs>
            <linearGradient :id="`scrap-shade-${sc.seed}`" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#fff2c8" stop-opacity="0.12" />
              <stop offset="1" stop-color="#46300e" stop-opacity="0.26" />
            </linearGradient>
          </defs>
          <path :d="sc.d" :fill="sc.paper" />
          <!-- a little grubbier toward the tear -->
          <path :d="sc.d" :fill="`url(#scrap-shade-${sc.seed})`" />
          <!-- the torn edge: pale, fuzzy paper fibres -->
          <path :d="sc.edge" fill="none" stroke="#e6d8b0" stroke-opacity="0.42" stroke-width="1.4" stroke-linejoin="round" />
        </svg>
        <div
          ref="scroller"
          class="notes-scroll"
          data-lenis-prevent-horizontal
          @scroll.passive="edges"
          @pointerdown="dragStart"
          @pointermove="dragMove"
          @pointerup="dragEnd"
          @pointercancel="dragEnd"
          @click.capture="onClickCapture"
          @dragstart.prevent
        >
          <ul class="notes" role="list">
            <li
              v-for="(n, i) in notes"
              :key="n.slug"
              ref="slots"
              class="note-slot"
              :class="{ away: notesUi.away === i }"
              :style="{ '--tilt': `${tilts[i]}deg` }"
            >
              <button
                type="button"
                class="note"
                :aria-label="label(i)"
                @click="open(i)"
                @pointerenter="hold(i, true)"
                @pointerleave="hold(i, false)"
                @focus="onFocus(i)"
                @blur="hold(i, false)"
              >
                <span class="note-paper">
                  <!-- the date and its time each stay in one piece, so a narrow note breaks the line between them -->
                  <time class="note-date" :datetime="machineDate(n)"><span>{{ dayOf(n) }}</span> <span v-if="n.time">{{ timeOf(n) }}</span></time>
                  <span class="note-title">{{ n.title }}</span>
                </span>
                <span class="pin" :class="{ ember: fresh[i] }" aria-hidden="true" />
                <span v-if="fresh[i]" class="sr-only">New</span>
              </button>
            </li>
          </ul>
        </div>
        <button type="button" class="board-arrow prev" :class="{ shown: more.left }" :tabindex="more.left ? 0 : -1" :aria-hidden="!more.left" aria-label="Newer notes" @click="page(-1)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15.8 2.6 18.8 5.6 12.4 12 18.8 18.4 15.8 21.4 6.4 12Z" fill="currentColor" /></svg>
        </button>
        <button type="button" class="board-arrow next" :class="{ shown: more.right }" :tabindex="more.right ? 0 : -1" :aria-hidden="!more.right" aria-label="Older notes" @click="page(1)">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 2.6 5.2 5.6 11.6 12 5.2 18.4 8.2 21.4 17.6 12Z" fill="currentColor" /></svg>
        </button>
      </div>
      <!-- a plain wooden frame: four flat rails mitred at the corners, nailed together -->
      <span class="rail top" aria-hidden="true" />
      <span class="rail left" aria-hidden="true" />
      <span class="rail right" aria-hidden="true" />
      <span class="rail bottom" aria-hidden="true"><span class="carving">A.C.</span></span>
      <span v-for="c in ['tl', 'tr', 'bl', 'br']" :key="c" class="nail" :class="c" aria-hidden="true" />
    </section>
  </div>
</template>

<style scoped>
.board-wrap {
  /* the frame's rail width, shared with the easel's legs */
  --rail: clamp(11px, 1.6dvh, 15px);
  position: relative;
  z-index: 1;
  width: var(--board-w, 100%);
}
/* the easel's legs: flat planks of the frame's wood, splayed behind the board */
.leg {
  position: absolute;
  z-index: -1;
  top: 34%;
  width: calc(var(--rail) * 0.85);
  height: calc(66% + var(--easel-drop, 160px));
  border-radius: 1px;
  background:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='220'%3E %3Cfilter id='b' x='0' y='0' width='100%25' height='100%25' color-interpolation-filters='sRGB'%3E %3CfeTurbulence type='fractalNoise' baseFrequency='0.42 0.012' numOctaves='2' seed='9' stitchTiles='stitch'/%3E %3CfeColorMatrix values='0 0 0 0 0.16 0 0 0 0 0.09 0 0 0 0 0.03 -3.2 0 0 0 1.55'/%3E %3C/filter%3E %3Crect width='40' height='220' filter='url(%23b)'/%3E %3C/svg%3E"),
    linear-gradient(90deg, #5c412a, #4b3420 50%, #3a2717);
  box-shadow: inset 0 0 0 1px rgba(40, 20, 6, 0.35), 0 3px 6px rgba(0, 0, 0, 0.4);
  transform-origin: 50% 0;
}
.leg.left {
  left: 30%;
  rotate: 16deg;
}
.leg.right {
  right: 30%;
  rotate: -16deg;
}
.board {
  position: relative;
  /* the cork sits just inside the frame's rails */
  padding: calc(var(--rail) * 0.92);
  box-shadow:
    0 20px 26px -12px rgba(0, 0, 0, 0.7),
    calc(var(--fire-dx, 0) * 14px) calc(var(--fire-dy, 0) * 14px) 34px rgba(255, 120, 40, calc(var(--fire-flicker, 0) * 0.3));
}
/* the campfire lighting the board: warm light added on top, strongest on the side facing the fire and
   flickering with it, while the far side stays in the night's shadow */
.board::after {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(var(--fire-angle, 90deg), transparent 30%, rgba(255, 128, 48, calc(var(--fire-flicker, 0) * 0.42)) 100%);
  mix-blend-mode: screen;
  pointer-events: none;
  z-index: 6;
}
.cork {
  /* the strip of cork above the notes that the tape label sits in, so notes never slide under it */
  --tape-room: clamp(19px, 2.7dvh, 24px);
  position: relative;
  /* cork: chunky granules in a few light, warm tones, with fine flecks between them */
  background: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E %3Cfilter id='f' color-interpolation-filters='sRGB'%3E %3CfeTurbulence type='fractalNoise' baseFrequency='1.2' numOctaves='2' seed='2' stitchTiles='stitch'/%3E %3CfeColorMatrix values='0 0 0 0 0.2 0 0 0 0 0.11 0 0 0 0 0.05 0 0 0 1.7 -0.95'/%3E %3C/filter%3E %3Crect width='120' height='120' filter='url(%23f)'/%3E %3C/svg%3E"), url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E %3Cfilter id='g' x='0' y='0' width='100%25' height='100%25' color-interpolation-filters='sRGB'%3E %3CfeTurbulence type='fractalNoise' baseFrequency='0.13' numOctaves='3' seed='7' stitchTiles='stitch'/%3E %3CfeColorMatrix values='1 0 0 0 0 1 0 0 0 0 1 0 0 0 0 0 0 0 0 1'/%3E %3CfeComponentTransfer%3E %3CfeFuncR type='discrete' tableValues='0.44 0.48 0.52 0.56 0.6 0.63'/%3E %3CfeFuncG type='discrete' tableValues='0.3 0.33 0.36 0.39 0.42 0.44'/%3E %3CfeFuncB type='discrete' tableValues='0.18 0.2 0.22 0.24 0.26 0.28'/%3E %3C/feComponentTransfer%3E %3C/filter%3E %3Crect width='180' height='180' filter='url(%23g)'/%3E %3C/svg%3E");
  background-size: 120px 120px, 180px 180px;
  box-shadow:
    /* sunk a little behind the frame */
    inset 0 3px 7px rgba(40, 18, 4, 0.4),
    inset 0 0 0 1px rgba(40, 18, 4, 0.35);
}
.cork-wear {
  position: absolute;
  inset: 0;
  pointer-events: none;
  /* sun-faded patches */
  background:
    radial-gradient(ellipse 30% 55% at 24% 40%, rgba(220, 180, 130, 0.1), transparent 70%),
    radial-gradient(ellipse 26% 60% at 74% 62%, rgba(220, 180, 130, 0.08), transparent 70%),
    radial-gradient(ellipse 18% 40% at 92% 30%, rgba(60, 30, 8, 0.14), transparent 70%);
}
/* tan masking tape, torn off the roll at both ends, with a label written on it in marker */
.tape {
  position: absolute;
  z-index: 2;
  top: clamp(3px, 0.6dvh, 6px);
  right: clamp(10px, 2.2%, 18px);
  padding: 0.14em 0.85em 0.1em;
  rotate: -3deg;
  font-family: 'Caveat Brush', var(--font-display);
  font-size: clamp(0.95rem, 1.1vw, 1.1rem);
  line-height: 1.15;
  white-space: nowrap;
  color: #1c1814;
  /* the marker bleeds very slightly into the tape */
  text-shadow: 0 0 0.6px rgba(28, 24, 20, 0.7);
  background:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='40'%3E%3Cfilter id='t' color-interpolation-filters='sRGB'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.6 0.9' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.35 0 0 0 0 0.27 0 0 0 0 0.14 0 0 0 0.7 -0.2'/%3E%3C/filter%3E%3Crect width='120' height='40' filter='url(%23t)' opacity='0.35'/%3E%3C/svg%3E"),
    linear-gradient(180deg, rgba(255, 240, 205, 0.12), transparent 45%, rgba(60, 40, 15, 0.12)),
    #b49c72;
  /* torn, ragged ends */
  clip-path: polygon(3% 0, 97% 0, 100% 14%, 96.5% 30%, 99.5% 47%, 96% 63%, 99% 80%, 96.5% 100%, 3.5% 100%, 0 86%, 3% 70%, 0.5% 52%, 3.5% 36%, 0 20%);
  pointer-events: none;
  user-select: none;
}
.scrap {
  position: absolute;
  overflow: visible;
  pointer-events: none;
  opacity: 0.9;
  filter: drop-shadow(0 1px 1px rgba(30, 14, 4, 0.5));
}
/* one rail of the frame: flat wood with the grain running along it, a slight bevel, and mitred
   corners. Lit from above, so the top rail is the palest and the bottom the darkest. */
.rail {
  position: absolute;
  z-index: 3;
  --t: var(--rail);
}
.rail::after {
  /* the fire-facing edge of the frame warms with the fire */
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(var(--fire-angle, 90deg), transparent 40%, rgba(255, 160, 70, calc(var(--fire-flicker, 0) * 0.3)) 100%);
  pointer-events: none;
}
.rail.top,
.rail.bottom {
  left: 0;
  right: 0;
  height: var(--t);
}
.rail.left,
.rail.right {
  top: 0;
  bottom: 0;
  width: var(--t);
}
.rail.top {
  top: 0;
  clip-path: polygon(0 0, 100% 0, calc(100% - var(--t)) 100%, var(--t) 100%);
  background:
    radial-gradient(ellipse 8px 3px at 27% 52%, rgba(70, 42, 18, 0.55), transparent 70%),
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='40'%3E %3Cfilter id='b' x='0' y='0' width='100%25' height='100%25' color-interpolation-filters='sRGB'%3E %3CfeTurbulence type='fractalNoise' baseFrequency='0.012 0.42' numOctaves='2' seed='5' stitchTiles='stitch'/%3E %3CfeColorMatrix values='0 0 0 0 0.16 0 0 0 0 0.09 0 0 0 0 0.03 -3.2 0 0 0 1.55'/%3E %3C/filter%3E %3Crect width='220' height='40' filter='url(%23b)'/%3E %3C/svg%3E"),
    linear-gradient(180deg, #74553a, #654830 45%, #553b26);
}
.rail.bottom {
  bottom: 0;
  clip-path: polygon(var(--t) 0, calc(100% - var(--t)) 0, 100% 100%, 0 100%);
  background:
    radial-gradient(ellipse 7px 3px at 64% 46%, rgba(50, 28, 10, 0.55), transparent 70%),
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='220' height='40'%3E %3Cfilter id='b' x='0' y='0' width='100%25' height='100%25' color-interpolation-filters='sRGB'%3E %3CfeTurbulence type='fractalNoise' baseFrequency='0.012 0.42' numOctaves='2' seed='5' stitchTiles='stitch'/%3E %3CfeColorMatrix values='0 0 0 0 0.16 0 0 0 0 0.09 0 0 0 0 0.03 -3.2 0 0 0 1.55'/%3E %3C/filter%3E %3Crect width='220' height='40' filter='url(%23b)'/%3E %3C/svg%3E"),
    linear-gradient(180deg, #4c3421, #432e1d 55%, #372518);
}
.rail.left {
  left: 0;
  clip-path: polygon(0 0, 100% var(--t), 100% calc(100% - var(--t)), 0 100%);
  background:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='220'%3E %3Cfilter id='b' x='0' y='0' width='100%25' height='100%25' color-interpolation-filters='sRGB'%3E %3CfeTurbulence type='fractalNoise' baseFrequency='0.42 0.012' numOctaves='2' seed='9' stitchTiles='stitch'/%3E %3CfeColorMatrix values='0 0 0 0 0.16 0 0 0 0 0.09 0 0 0 0 0.03 -3.2 0 0 0 1.55'/%3E %3C/filter%3E %3Crect width='40' height='220' filter='url(%23b)'/%3E %3C/svg%3E"),
    linear-gradient(90deg, #684b31, #5b412b 50%, #4d3724);
}
.rail.right {
  right: 0;
  clip-path: polygon(0 var(--t), 100% 0, 100% 100%, 0 calc(100% - var(--t)));
  background:
    radial-gradient(ellipse 3px 8px at 48% 38%, rgba(50, 28, 10, 0.5), transparent 70%),
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='220'%3E %3Cfilter id='b' x='0' y='0' width='100%25' height='100%25' color-interpolation-filters='sRGB'%3E %3CfeTurbulence type='fractalNoise' baseFrequency='0.42 0.012' numOctaves='2' seed='9' stitchTiles='stitch'/%3E %3CfeColorMatrix values='0 0 0 0 0.16 0 0 0 0 0.09 0 0 0 0 0.03 -3.2 0 0 0 1.55'/%3E %3C/filter%3E %3Crect width='40' height='220' filter='url(%23b)'/%3E %3C/svg%3E"),
    linear-gradient(90deg, #573d27, #4c3522 50%, #3f2c1d);
}
/* initials carved into the bottom rail */
.carving {
  position: absolute;
  right: 16%;
  top: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  font-family: var(--font-display);
  font-weight: 700;
  font-size: calc(var(--rail) * 0.66);
  letter-spacing: 0.08em;
  line-height: 1;
  color: rgba(34, 18, 6, 0.85);
  /* a pale lip under each cut, so the letters read as carved in */
  text-shadow: 0 1px 0 rgba(236, 196, 140, 0.45);
  pointer-events: none;
  user-select: none;
}
/* a nail at each mitred corner: a small domed iron head, a little dulled */
.nail {
  position: absolute;
  z-index: 4;
  width: calc(var(--rail) * 0.42);
  height: calc(var(--rail) * 0.42);
  margin: calc(var(--rail) * -0.21) 0 0 calc(var(--rail) * -0.21);
  border-radius: 50%;
  background:
    radial-gradient(circle at 34% 30%, rgba(255, 236, 200, 0.6) 0 12%, transparent 32%),
    radial-gradient(circle at 50% 50%, #7a766d, #55524b 55%, #35322d 90%);
  box-shadow:
    0 1px 1.5px rgba(0, 0, 0, 0.6),
    0 0 0 1px rgba(40, 22, 8, 0.35);
}
.nail.tl,
.nail.bl {
  left: calc(var(--rail) * 0.5);
}
.nail.tr,
.nail.br {
  left: calc(100% - var(--rail) * 0.5);
}
.nail.tl,
.nail.tr {
  top: calc(var(--rail) * 0.5);
}
.nail.bl,
.nail.br {
  top: calc(100% - var(--rail) * 0.55);
}
.notes-scroll {
  --pad: clamp(12px, 1.6vw, 20px);
  position: relative;
  z-index: 1;
  overflow-x: auto;
  overflow-y: hidden;
  scroll-snap-type: x mandatory;
  scroll-padding-inline: var(--pad);
  overscroll-behavior-x: contain;
  scrollbar-width: none;
  touch-action: pan-x pan-y;
  /* notes continuing out of view fade softly into the cork */
  --fade-l: 0px;
  --fade-r: 0px;
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 var(--fade-l), #000 calc(100% - var(--fade-r)), transparent);
  mask-image: linear-gradient(90deg, transparent, #000 var(--fade-l), #000 calc(100% - var(--fade-r)), transparent);
}
.notes-scroll::-webkit-scrollbar {
  display: none;
}
.more-left .notes-scroll {
  --fade-l: clamp(28px, 4vw, 48px);
}
.more-right .notes-scroll {
  --fade-r: clamp(28px, 4vw, 48px);
}
.notes-scroll.dragging {
  scroll-snap-type: none;
  cursor: grabbing;
  user-select: none;
}
.notes {
  display: flex;
  gap: var(--note-gap, clamp(14px, 1.7vw, 24px));
  width: max-content;
  margin: 0;
  /* room for the tape label and the pins above, and the lifted, fluttering edges below */
  padding: calc(var(--pad) + 4px + var(--tape-room)) var(--pad) calc(var(--pad) * 0.5 + 3px);
  list-style: none;
}
.note-slot {
  position: relative;
  flex: none;
  width: var(--note, clamp(104px, min(9.6vw, 15dvh), 140px));
  aspect-ratio: 1;
  scroll-snap-align: start;
}
.note {
  position: absolute;
  inset: 0;
  display: block;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transform: rotate(var(--tilt));
  transition: transform 0.32s cubic-bezier(0.34, 1.56, 0.64, 1);
  -webkit-user-drag: none;
}
.note:hover,
.note:focus-visible {
  transform: rotate(var(--tilt)) translateY(-5px) scale(1.035);
}
.note:focus-visible {
  outline: none;
}
.note:focus-visible .note-paper {
  outline: 3px solid var(--focus);
  outline-offset: 4px;
}
/* a classic yellow sticky note, pinned at the top, its free edge lifting in the heat */
.note-paper {
  --fire-dx: 0;
  --fire-dy: 0;
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
  padding: clamp(0.85rem, 1.6dvh, 1.1rem) 0.6rem 0.6rem;
  overflow: hidden;
  background:
    url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.95' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 0.45 0 0 0 0 0.36 0 0 0 0 0.1 0 0 0 0.45 0'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23g)' opacity='0.3'/%3E%3C/svg%3E"),
    linear-gradient(176deg, #d8c26e, #cbb156 60%, #bea24a);
  color: #33260f;
  /* cast away from the fire, a little longer when lifted */
  box-shadow:
    0 1px 1px rgba(60, 40, 0, 0.25),
    calc(var(--fire-dx) * -5px) 6px 9px -3px rgba(20, 10, 0, 0.5);
  transform-origin: 50% 0;
  transition: box-shadow 0.3s ease;
  will-change: transform;
}
.note:hover .note-paper,
.note:focus-visible .note-paper {
  box-shadow:
    0 1px 1px rgba(60, 40, 0, 0.25),
    calc(var(--fire-dx) * -7px) 14px 18px -4px rgba(20, 10, 0, 0.58);
}
/* the fire-facing edge warms, flickering with the fire */
.note-paper::before {
  content: '';
  position: absolute;
  inset: 0;
  background: linear-gradient(var(--fire-angle, 90deg), transparent 40%, rgba(255, 130, 40, calc(var(--fire-flicker, 0) * 0.28)) 100%);
  pointer-events: none;
}
/* a slight curl at the bottom-right corner */
.note-paper::after {
  content: '';
  position: absolute;
  right: 0;
  bottom: 0;
  width: 34%;
  height: 22%;
  background: linear-gradient(140deg, transparent 45%, rgba(90, 64, 8, 0.2) 75%, rgba(240, 225, 170, 0.32));
  border-top-left-radius: 70% 90%;
  pointer-events: none;
}
.note-date {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  column-gap: 0.25em;
}
.note-date > span {
  white-space: nowrap;
}
.note-date {
  font-style: italic;
  font-size: 0.74rem;
  line-height: 1.2;
  color: #5a4519;
  font-variant-numeric: tabular-nums;
}
.note-title {
  position: relative;
  /* a single long word breaks (with a hyphen where the browser can) instead of running off the paper */
  overflow-wrap: break-word;
  hyphens: auto;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
  font-family: var(--font-display);
  font-size: clamp(0.92rem, 1.1vw, 1.02rem);
  line-height: 1.2;
  text-wrap: pretty;
}
/* the pushpin: a muted warm red against the yellow */
.pin {
  position: absolute;
  left: 50%;
  top: -5px;
  width: 14px;
  height: 14px;
  margin-left: -7px;
  border-radius: 50%;
  background: radial-gradient(circle at 35% 30%, #e9a596 0 12%, #b4513f 38%, #8a3326 78%, #62211a);
  box-shadow: 0 2px 2px rgba(0, 0, 0, 0.45), 1px 4px 4px rgba(0, 0, 0, 0.22);
  z-index: 2;
}
/* new posts: an ember pin, glowing deep orange with the fire's flicker */
.pin.ember {
  background: radial-gradient(circle at 38% 32%, #fff0c0 0 10%, #ffb14a 30%, #e8601a 62%, #9a2c08);
  box-shadow:
    0 2px 2px rgba(0, 0, 0, 0.4),
    0 0 calc(5px + var(--fire-flicker, 0.8) * 9px) calc(1px + var(--fire-flicker, 0.8) * 2px) rgba(255, 110, 25, calc(0.45 + var(--fire-flicker, 0.8) * 0.35));
}
.away .note-paper,
.away .pin {
  visibility: hidden;
}
.board-arrow {
  position: absolute;
  /* above the frame's rails */
  z-index: 5;
  top: 50%;
  width: 32px;
  height: 40px;
  margin-top: -20px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 2px;
  /* a scrap of the polaroids' paper, with an inked chevron */
  background: rgba(239, 229, 208, 0.92);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
  color: #4a3b30;
  cursor: pointer;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.25s ease, background 0.2s ease;
}
.board-arrow.shown {
  opacity: 1;
  pointer-events: auto;
}
.board-arrow:hover {
  background: #f7f0e0;
}
.board-arrow svg {
  width: 18px;
  height: 18px;
}
.board-arrow.prev {
  left: calc(var(--rail) * 0.5 + 4px);
}
.board-arrow.next {
  right: calc(var(--rail) * 0.5 + 4px);
}
@media (prefers-reduced-motion: reduce) {
  .note,
  .board-arrow {
    transition: none;
  }
  /* the ember keeps a steady glow */
  .pin.ember {
    box-shadow: 0 2px 2px rgba(0, 0, 0, 0.4), 0 0 11px 2px rgba(255, 110, 25, 0.7);
  }
}
</style>

<style>
.note-slot .spark {
  position: absolute;
  z-index: 3;
  width: 3px;
  height: 3px;
  margin: -1.5px 0 0 -1.5px;
  border-radius: 50%;
  background: #ffc46a;
  box-shadow: 0 0 6px 1px rgba(255, 130, 30, 0.85);
  pointer-events: none;
}
</style>
