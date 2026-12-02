import { state } from '~/core/state'

// One firelight for everything by the campfire. Each frame, the tableau's root gets the fire's
// screen position and current light as CSS variables (--fire-x, --fire-y, --fire-flicker), and
// every lit piece (the polaroids, the notes board and each note) works out from those same
// numbers which side of it faces the fire. So the glow, and how hard a note flutters in the
// heat, always agree with where the fire actually is.

/** The fire's spot on screen (a sensible stand-in, lower right, before it's lit). */
export function firePoint() {
  const on = state.fireScreen.visible
  return { x: on ? state.fireScreen.x : innerWidth * 0.75, y: on ? state.fireScreen.y : innerHeight * 0.6 }
}

/** Write the shared variables onto the tableau's root. */
export function publishFire(root: HTMLElement) {
  const f = firePoint()
  root.style.setProperty('--fire-x', `${f.x.toFixed(1)}px`)
  root.style.setProperty('--fire-y', `${f.y.toFixed(1)}px`)
  root.style.setProperty('--fire-flicker', state.fireFlicker.toFixed(3))
}

/**
 * Light one element from the fire: sets which way the fire lies from its centre (--fire-angle,
 * --fire-dx, --fire-dy) and returns its distance from the fire in CSS px.
 */
export function lightFrom(el: HTMLElement, rect = el.getBoundingClientRect()) {
  const f = firePoint()
  const dx = f.x - (rect.left + rect.width / 2), dy = f.y - (rect.top + rect.height / 2)
  const len = Math.hypot(dx, dy) || 1
  el.style.setProperty('--fire-angle', `${((Math.atan2(dx, -dy) * 180) / Math.PI).toFixed(1)}deg`)
  el.style.setProperty('--fire-dx', (dx / len).toFixed(3))
  el.style.setProperty('--fire-dy', (dy / len).toFixed(3))
  return len
}
