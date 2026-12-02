<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { World } from '~/core/world'
import { roles } from '~/data/content'
import { ui } from '~/composables/useStory'
import { sectionForPath } from '~/core/timeline'
import { projectFromHash } from '~/composables/useProjects'
import { noteFromHash } from '~/data/notes'

const canvas = ref<HTMLCanvasElement | null>(null)
const fade = ref<HTMLCanvasElement | null>(null)
let instance: World | null = null

onMounted(() => {
  try {
    create()
  } catch (err) {
    // No WebGL: fall back to a plain, static page (see .no-webgl in main.css).
    console.warn('3D unavailable, showing the static page.', err)
    document.documentElement.classList.add('no-webgl')
    ui.ready = true
  }
})

function create() {
  instance = new World({
    canvas: canvas.value!,
    fadeCanvas: fade.value!,
    reduced: ui.reduced,
    roleCount: roles.length,
    // a link to a later chapter (or straight to a project) needs its scenery before the loader lifts
    eager: sectionForPath(location.pathname) > 0 || projectFromHash() >= 0 || noteFromHash() >= 0,
    onLoadProgress: (f) => (ui.loadProgress = f),
    onReady: () => (ui.ready = true),
    onTier: (t) => (ui.tier = t),
  })
  void instance.start()
}

onBeforeUnmount(() => instance?.dispose())
</script>

<template>
  <div class="world" aria-hidden="true">
    <canvas ref="canvas" class="world-canvas" />
    <canvas ref="fade" class="world-fade" />
  </div>
</template>
