<script setup lang="ts">
import { animate } from 'animejs'
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { T, damp, smooth } from '~/core/timeline'
import { state } from '~/core/state'
import { getScroll } from '~/core/scroll'
import { about } from '~/data/content'
import { albums } from '~/data/albums'
import { notes } from '~/data/notes'
import { notesUi } from '~/composables/useNotes'
import { lightFrom, publishFire } from '~/composables/useFirelight'
import { ui, useFrame } from '~/composables/useStory'
import AlbumCard from './AlbumCard.vue'
import NotesBoard from './NotesBoard.vue'

// The campfire plateau: one tableau by the fire, top to bottom the About Me blurb, the photo albums,
// and the notes board standing on its easel. On laptops and desktops all
// three fit on screen together while the camera holds; where they don't (short windows, phones),
// the column slides gently up through the plateau instead, and the floating About lettering
// (scenes/words.ts) follows it. Every piece reads the same firelight (useFirelight).

const TILTS = [-2, 1, -1, 1.5]
const compact = ref(false)
const inner = ref<HTMLElement | null>(null)
const cards = ref<InstanceType<typeof AlbumCard>[]>([])
const expanded = ref<number | null>(null)
const modal = ref<HTMLElement | null>(null)
const closeBtn = ref<HTMLButtonElement | null>(null)
/** Browsing state (no reactivity needed: read each frame). */
const browse = { albums: false, albumFocus: false, board: false }
let opener: HTMLElement | null = null
/** How far the column overflows the screen (CSS px), measured on resize, not every frame. */
let overflow = 0

let mq: MediaQueryList | null = null
const onMq = () => (compact.value = !!mq?.matches)

function measure() {
  const el = inner.value
  const block = el?.parentElement
  if (!el || !block) return
  const cs = getComputedStyle(block)
  const room = block.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)
  overflow = Math.max(0, el.offsetHeight - room)
}
let ro: ResizeObserver | null = null

onMounted(() => {
  mq = matchMedia('(max-width: 640px)')
  onMq()
  mq.addEventListener('change', onMq)
  ro = new ResizeObserver(measure)
  if (inner.value) ro.observe(inner.value)
  addEventListener('resize', measure)
  measure()
})
onBeforeUnmount(() => {
  mq?.removeEventListener('change', onMq)
  ro?.disconnect()
  removeEventListener('resize', measure)
})

useFrame(() => {
  if (!ui.albumsNear && state.p > 0.76) ui.albumsNear = true
  const [, b, c, d] = T.about
  const inRange = state.p > T.about[0] && state.p < d
  // hold the camera still while someone is reading or browsing
  const browsing = inRange && (browse.albums || browse.albumFocus || browse.board || expanded.value !== null || notesUi.index >= 0)
  state.holdCamera = damp(state.holdCamera, browsing ? 1 : 0, 4, state.dt)
  const el = inner.value
  if (!inRange || !el) return

  // the column slides up through the middle of the plateau when it's taller than the screen
  const w = c - b
  const shift = overflow * smooth(state.p, b + w * 0.12, c - w * 0.12)
  state.aboutShift = shift
  el.style.translate = shift ? `0 ${(-shift).toFixed(1)}px` : ''

  // behind an open note the tableau dims and blurs along with the world (the case study's backdrop)
  const k = state.backdropAmt
  el.style.filter = k > 0.002 ? `blur(${(k * 6).toFixed(2)}px) saturate(${(1 - 0.25 * k).toFixed(3)}) brightness(${(1 - 0.5 * k).toFixed(3)})` : ''

  // one firelight for the whole tableau (and the enlarged album, which sits outside the column)
  const block = el.parentElement
  if (block) publishFire(block)
  const lit = [...cards.value.map((card) => card?.root), expanded.value !== null ? modal.value?.querySelector<HTMLElement>('.album') : null].filter((x): x is HTMLElement => !!x)
  const rects = lit.map((x) => x.getBoundingClientRect())
  lit.forEach((x, i) => lightFrom(x, rects[i]))
})

async function open(i: number, from: HTMLElement) {
  opener = from
  expanded.value = i
  ui.albumOpen = true
  getScroll()?.stop()
  await nextTick()
  closeBtn.value?.focus()
  const card = modal.value?.querySelector('.album')
  if (card && !ui.reduced) animate(card, { scale: [0.7, 1], opacity: [0, 1], duration: 380, ease: 'outBack(1.4)' })
}

function close() {
  expanded.value = null
  ui.albumOpen = false
  getScroll()?.start()
  opener?.querySelector<HTMLElement>('.album-window')?.focus()
}

function trapTab(e: KeyboardEvent) {
  if (e.key !== 'Tab' || !modal.value) return
  const f = [...modal.value.querySelectorAll<HTMLElement>('button, [tabindex="0"]')]
  if (!f.length) return
  const first = f[0]!, last = f[f.length - 1]!
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault()
    last.focus()
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault()
    first.focus()
  }
}
</script>

<template>
  <TextBlock :range="T.about" label="About Me" class="about">
    <div ref="inner" class="about-inner" :style="{ '--album-n': albums.length }">
      <!-- the lettering floats in the firelight here (scenes/words.ts) -->
      <div class="about-copy">
        <h2 class="ghost headline">About Me</h2>
        <p class="ghost">{{ about }}</p>
      </div>
      <div
        class="albums"
        @pointerenter="browse.albums = true"
        @pointerleave="browse.albums = false"
        @focusin="browse.albumFocus = true"
        @focusout="browse.albumFocus = false"
      >
        <h3 class="sr-only">Hobbies</h3>
        <AlbumCard
          v-for="(a, i) in albums"
          :key="a.id"
          ref="cards"
          :album="a"
          :tilt="compact ? 0 : TILTS[i % TILTS.length]!"
          :compact="compact"
          :load="ui.albumsNear"
          @expand="open(i, $event)"
        />
      </div>
      <NotesBoard v-if="notes.length" @engage="browse.board = $event" />
    </div>
    <div
      v-if="expanded !== null"
      ref="modal"
      class="album-modal"
      role="dialog"
      aria-modal="true"
      :aria-label="`${albums[expanded]!.name} album`"
      @click.self="close"
      @keydown.esc="close"
      @keydown="trapTab"
    >
      <button ref="closeBtn" type="button" class="icon-btn modal-close" aria-label="Close album" @click="close">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" /></svg>
      </button>
      <!-- `load` must be passed: Vue reads a missing boolean prop as false, which would show no photos -->
      <AlbumCard :album="albums[expanded]!" :tilt="0" :load="true" class="modal-card" />
    </div>
  </TextBlock>
</template>

<style scoped>
.about {
  align-items: flex-start;
  justify-content: flex-start;
  /* a slim margin above About Me and below the polaroids, so the whole tableau fits */
  padding-top: clamp(20px, 6.5dvh, 76px);
  padding-bottom: clamp(16px, 4dvh, 44px);
}
.about-inner {
  /* sizes: the board spans four polaroid slots and their gaps; the polaroids themselves are 10% larger */
  --slot-w: clamp(112px, min(11vw, 22.5dvh), 176px);
  --album-gap: clamp(1.1rem, 2.8vw, 2.6rem);
  /* the board: about 85% as wide as four polaroid slots, left-aligned with them, with slightly smaller notes */
  --board-w: calc((var(--album-n) * var(--slot-w) + (var(--album-n) - 1) * var(--album-gap)) * 0.85);
  --note: clamp(104px, min(8.8vw, 14.5dvh), 126px);
  /* the polaroids are a touch bigger than the board's share, so their row runs a little past its right end */
  --card-w: calc(var(--slot-w) * 1.1);
  /* the easel's legs reach a little way below the board */
  --easel-drop: calc(var(--slot-w) * 0.5);
  display: flex;
  flex-direction: column;
  gap: clamp(0.9rem, 3.4dvh, 2.2rem);
  width: min(1000px, 70vw);
  /* centred in the room that's left; once the column is taller than the screen, it starts at the top */
  margin: auto 0 auto 2vw;
  will-change: translate;
}
.about-copy {
  align-self: flex-start;
  max-width: 34rem;
  /* a little more air between the blurb and the polaroids than between the other pieces */
  margin-bottom: clamp(0.4rem, 1.8dvh, 1rem);
  text-align: left;
}
.about-copy h2 {
  margin: 0 0 0.35rem;
  font-size: clamp(1.6rem, 3.4vw, 2.5rem);
  line-height: 1.1;
}
.about-copy p {
  margin: 0;
  font-size: clamp(1.2rem, 1.8vw, 1.35rem);
  line-height: 1.35;
}
.albums {
  position: relative;
  /* above the board's easel */
  z-index: 2;
  display: flex;
  flex-wrap: nowrap;
  gap: var(--album-gap);
  align-items: flex-start;
}
.album-modal {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgba(6, 4, 10, 0.55);
  --card-w: min(80vw, 46vh);
}
.modal-close {
  position: absolute;
  top: max(16px, env(safe-area-inset-top));
  right: 16px;
}

@media (max-width: 640px) {
  .about {
    padding-top: max(9vh, 56px);
    padding-bottom: max(6vh, 40px);
  }
  .about-inner {
    /* phones: the same stack, a full-width column that scrolls gently through the plateau */
    --card-w: min(calc((100vw - 56px - 1rem) / 2), 21vh);
    --album-gap: 1rem;
    --board-w: 100%;
    --note: 112px;
    --note-gap: 12px;
    --easel-drop: calc(var(--card-w) * 0.4);
    width: 100%;
    margin: auto 0;
    gap: 1.6rem;
  }
  .about-copy {
    align-self: stretch;
    max-width: none;
  }
  .albums {
    /* phones: a 2 × 2 stack, so each polaroid stays big enough to see */
    flex-wrap: wrap;
    justify-content: center;
    gap: 1rem;
    align-self: center;
  }
}
</style>
