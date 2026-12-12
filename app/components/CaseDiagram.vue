<script setup lang="ts">
import { computed, useId } from 'vue'
import Cube3D from './Cube3D.vue'
import type { CasePreview } from '~/utils/cube'
import { cubeModel } from '~/utils/cube'
import { colorFor, diagramCells, stickerLabelColor } from '~/utils/diagram'
import type { DiagramData } from '~/utils/diagram'
const props = withDefaults(defineProps<{ preview?: CasePreview; diagram?: DiagramData; set: string; palette?: Record<string, string>; large?: boolean; interactive?: boolean; selected?: string; net?: boolean }>(), { net: undefined })
const emit = defineEmits<{ sticker: [id: string]; view: [value: {yaw:number;pitch:number}] }>()
const uid = useId().replace(/:/g, '')
const isNet = computed(() => props.net ?? props.set === 'F2L')
const facelets = computed(() => {
  if (props.diagram) return props.diagram.faces
  const result = cubeModel.facelets(cubeModel.solved())
  if (props.preview) for (const face of ['U','F','R','B','L'] as const) props.preview[face].split('').forEach((color, i) => { result[face][i] = color })
  return result
})
const cells = computed(() => diagramCells(facelets.value, props.diagram?.rotation || 0, isNet.value, props.diagram?.style === 'guide'))
const colors = computed(() => props.diagram?.style === 'guide' ? { ...props.diagram.palette } : { ...props.palette, ...props.diagram?.palette })
const paths = computed(() => (props.diagram?.arrows || []).flatMap((a, index) => {
  const from = cells.value.find(c => c.id === a.from), to = cells.value.find(c => c.id === a.to)
  if (!from || !to) return []
  const x = from.x + from.w / 2, y = from.y + from.h / 2, tx = to.x + to.w / 2, ty = to.y + to.h / 2
  return [{ ...a, index, d: `M${x},${y} Q${(x+tx)/2 - (ty-y)*a.bend},${(y+ty)/2 + (tx-x)*a.bend} ${tx},${ty}` }]
}))
</script>
<template>
  <div class="case-diagram-shell" :class="{ 'diagram-large': large, 'diagram-net': isNet }">
    <Cube3D v-if="isNet" :faces="facelets" :palette="colors" :label="`${set} interactive 3D diagram`" :controls="large || interactive" :interactive="interactive" :selected="selected" :labels="diagram?.labels" :focus="diagram?.focus" :focus-pair="diagram?.focusPair" :diagram-style="diagram?.style" :muted="diagram?.muted" :arrows="diagram?.arrows" :view="{yaw:(diagram?.view?.yaw ?? 35)+(diagram?.rotation || 0)*90,pitch:diagram?.view?.pitch ?? 27}" @sticker="emit('sticker', $event)" @view="emit('view', {yaw:$event.yaw-(diagram?.rotation || 0)*90,pitch:$event.pitch})" />
    <svg v-else class="sticker-diagram" :viewBox="diagram?.style === 'guide' ? '19 19 110 110' : '0 0 148 154'" :role="interactive ? 'group' : 'img'" :aria-label="`${set} ${isNet ? 'six-face' : 'top-view'} diagram${set === 'OLL' ? ', yellow orientation only' : ''}`">
      <defs><marker v-for="arrow in paths" :id="`${uid}-${arrow.index}`" :key="arrow.index" markerWidth="5" markerHeight="5" refX="3.8" refY="2.5" orient="auto-start-reverse"><path d="M0 0 L5 2.5 L0 5 Z" :fill="arrow.color" /></marker></defs>
      <g v-for="cell in cells" :key="cell.id" :data-sticker="cell.id" :tabindex="interactive ? 0 : undefined" :role="interactive ? 'button' : undefined" :aria-label="`${cell.id}: ${set === 'OLL' ? cell.color === 'U' ? 'yellow' : 'unmarked' : cell.color}`" :class="{ 'editable-sticker': interactive, 'selected-sticker': selected === cell.id }" @click="interactive && emit('sticker', cell.id)" @keydown.enter.prevent="interactive && emit('sticker', cell.id)" @keydown.space.prevent="interactive && emit('sticker', cell.id)">
        <rect :x="cell.x" :y="cell.y" :width="cell.w" :height="cell.h" :rx="diagram?.style === 'guide' ? cell.face === 'U' ? 4 : 1 : 3" :fill="colorFor(cell, set, colors, diagram?.focus, facelets, diagram?.focusPair, diagram?.style, diagram?.muted)" :stroke="selected === cell.id ? '#ffffff' : diagram?.style === 'guide' ? '#161616' : '#162036'" :stroke-width="selected === cell.id ? 3 : 1" />
        <text v-if="diagram?.labels" :x="cell.x + cell.w / 2" :y="cell.y + cell.h / 2 + 3" text-anchor="middle" font-size="8" :fill="set === 'F2L' ? stickerLabelColor(colorFor(cell, set, colors, diagram?.focus, facelets, diagram?.focusPair, diagram?.style, diagram?.muted)) : '#101a2b'" font-weight="700" pointer-events="none">{{ set === 'OLL' ? (cell.color === 'U' ? 'Y' : '·') : set === 'F2L' ? cell.id : cell.color }}</text>
      </g>
      <g pointer-events="none"><path v-for="arrow in paths" :key="arrow.index" :d="arrow.d" :stroke="arrow.color" fill="none" stroke-width="2.2" stroke-linecap="round" :marker-end="`url(#${uid}-${arrow.index})`" :marker-start="arrow.double ? `url(#${uid}-${arrow.index})` : undefined" /></g>
      <text v-if="!isNet && diagram?.style !== 'guide'" x="74" y="152" text-anchor="middle" font-size="6" fill="#8292ac" letter-spacing="2">FRONT</text>
    </svg>
  </div>
</template>
