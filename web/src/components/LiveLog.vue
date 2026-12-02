<script setup lang="ts">
import type { DisplayLine } from "../liveEventsGrouping";

/** The running attempt's latest events, newest last, as `groupThinking` groups them. */
defineProps<{ lines: DisplayLine[] }>();
</script>

<template>
  <div class="log" role="log" aria-live="polite" aria-label="Live progress">
    <div v-if="!lines.length" class="muted">Waiting for the Agent's first event…</div>
    <div v-for="(l, i) in lines" :key="i"><span class="t">{{ l.at }}</span> <span class="kind">{{ l.kind }}</span> {{ l.summary }}<span v-if="l.count !== undefined" class="muted"> ×{{ l.count }}</span></div>
  </div>
</template>

<style scoped>
.log { background: #050a12; border: 1px solid var(--border); border-radius: var(--radius-md); padding: var(--sp-3); font: var(--fs-xs)/1.6 var(--font-mono); color: #b9c6d6; max-height: 18rem; overflow-y: auto; }
.log .t { color: var(--ai); }
.log .kind { color: var(--text-muted); }
</style>
