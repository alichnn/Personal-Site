<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { state } from '~/core/state'
import { SECTIONS, T, sectionAt } from '~/core/timeline'
import { flyToProgress } from '~/core/scroll'
import { ui, useFrame } from '~/composables/useStory'

// The chapter legend: a quiet, right-aligned column of small capitals in the top-right corner.
// The current chapter is set in bold with a small solid diamond in the margin beside it. It shows for a
// few seconds when the hero greeting appears (so visitors know it's there), then stays out of the way
// until the cursor comes near the top-right corner, or it has focus. Touch screens have no cursor, so
// there it appears with any touch or scroll and fades after a few seconds of stillness.

const RADIUS = 400 // about 3 times the sound button's reach
const HINT_MS = 4500
const IDLE_MS = 3000
const TOUCH_ACTIVITY = ['touchstart', 'scroll'] as const

const active = ref(0)
const inStory = ref(false)
const nav = ref<HTMLElement | null>(null)
/** Cursor within reach of the corner. */
const near = ref(false)
/** The first-appearance hint, or recent touch activity. */
const awake = ref(false)
/** Pointer over the legend or keyboard focus inside it: never fade then. */
const engaged = ref(false)
let timer: ReturnType<typeof setTimeout> | null = null
let touch = matchMedia('(hover: none)').matches

function wakeFor(ms: number) {
  awake.value = true
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => (awake.value = false), ms)
}
function onMove(e: PointerEvent) {
  if (e.pointerType === 'touch') return
  touch = false
  const r = nav.value?.getBoundingClientRect()
  if (!r) return
  near.value = Math.hypot(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2)) < RADIUS
}
function onTouchActivity() {
  if (touch) wakeFor(IDLE_MS)
}

onMounted(() => {
  addEventListener('pointermove', onMove, { passive: true })
  for (const e of TOUCH_ACTIVITY) addEventListener(e, onTouchActivity, { passive: true, capture: true })
})
onBeforeUnmount(() => {
  removeEventListener('pointermove', onMove)
  for (const e of TOUCH_ACTIVITY) removeEventListener(e, onTouchActivity, { capture: true })
  if (timer) clearTimeout(timer)
})

// the first time the legend becomes available, show it briefly
let hinted = false
watch(inStory, (on, was) => {
  if (on && !was && !hinted) {
    hinted = true
    wakeFor(HINT_MS)
  }
})

useFrame(() => {
  const p = state.p
  inStory.value = p >= T.hero[0]
  active.value = sectionAt(p)
})

function go(i: number) {
  flyToProgress(SECTIONS[i]!.to, ui.reduced)
  // the address follows legend clicks, so it can be copied and shared (no extra back-button steps)
  history.replaceState(history.state, '', SECTIONS[i]!.path)
}
</script>

<template>
  <nav
    ref="nav"
    class="legend"
    :class="{ shown: inStory && !ui.albumOpen && !ui.projectOpen && !ui.noteOpen && (near || awake || engaged) }"
    aria-label="Sections"
    @pointerenter="engaged = true"
    @pointerleave="engaged = false"
    @focusin="engaged = true"
    @focusout="engaged = false"
  >
    <ul>
      <li v-for="(s, i) in SECTIONS" :key="s.label">
        <button type="button" :class="{ active: i === active }" :aria-current="i === active ? 'location' : undefined" @click="go(i)">
          {{ s.label }}
        </button>
      </li>
    </ul>
  </nav>
</template>

<style scoped>
.legend {
  position: fixed;
  top: max(26px, env(safe-area-inset-top));
  right: max(40px, env(safe-area-inset-right));
  z-index: 12;
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.9s ease;
}
.legend.shown {
  opacity: 1;
  pointer-events: auto;
  transition-duration: 0.45s;
}
ul {
  display: grid;
  justify-items: end;
  gap: 0.15rem;
  margin: 0;
  padding: 0;
  list-style: none;
}
button {
  position: relative;
  appearance: none;
  border: 0;
  padding: 0.2rem 0;
  background: none;
  /* translucent ivory: present but quiet; the current chapter a little stronger */
  color: rgba(246, 238, 221, 0.5);
  font-family: var(--font);
  font-size: 0.92rem;
  font-weight: 400;
  line-height: 1.2;
  letter-spacing: 0.24em;
  text-transform: uppercase;
  text-align: right;
  white-space: nowrap;
  /* a faint halo only: a hard shadow would show through the translucent letters and grey them */
  text-shadow: 0 0 12px rgba(10, 14, 34, 0.22);
  cursor: pointer;
  transition: color 0.3s ease;
}
/* a small diamond in the right margin, like a printer's mark: the words never shift and the marks line up */
button::before {
  content: '';
  position: absolute;
  left: calc(100% + 11px);
  top: 50%;
  width: 6px;
  height: 6px;
  margin-top: -3px;
  box-sizing: border-box;
  border: 1.5px solid currentColor;
  background: currentColor;
  box-shadow: 0 0 6px rgba(10, 14, 34, 0.35);
  transform: rotate(45deg) scale(0);
  transition: transform 0.35s cubic-bezier(0.34, 1.56, 0.64, 1), background-color 0.2s ease;
}
button:hover {
  color: rgba(246, 238, 221, 0.68);
}
button.active {
  font-weight: 700;
  color: rgba(246, 238, 221, 0.75);
}
button.active::before {
  transform: rotate(45deg) scale(1);
}
/* hovering another chapter shows a hollow diamond */
button:not(.active):hover::before {
  background-color: transparent;
  transform: rotate(45deg) scale(0.9);
}
button:focus-visible {
  outline: 2px solid var(--focus);
  outline-offset: 4px;
}
@media (max-width: 640px) {
  .legend {
    top: max(16px, env(safe-area-inset-top));
    right: max(32px, env(safe-area-inset-right));
  }
  button {
    font-size: 0.82rem;
    letter-spacing: 0.2em;
  }
}
@media (prefers-reduced-motion: reduce) {
  .legend,
  button::before {
    transition: none;
  }
}
</style>
