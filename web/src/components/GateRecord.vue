<script setup lang="ts">
import { computed } from "vue";
import type { Gate } from "../api";
import { handBackText, signature } from "../autopilot";
import { gateTitle } from "../runDetail";
import { gateStatus } from "../status";
import Markdown from "./Markdown.vue";
import StatusChip from "./StatusChip.vue";

/**
 * A Gate as the Run detail keeps it: why it opened, what it showed, how the human or the Orchestrator decided it and with
 * which Feedback. `nested` when it sits in an attempt's tab; `asDoc` shows a Spec as the page to read. Its slot goes last.
 */
const props = defineProps<{ gate: Gate; asDoc?: boolean; nested?: boolean }>();
const handBack = computed(() => handBackText(props.gate));
</script>

<template>
  <div class="gate-record">
    <component :is="nested ? 'h3' : 'h2'">{{ gateTitle(gate) }} <span class="n">Iteration {{ gate.iteration }}</span></component>
    <p class="muted">{{ gate.kind === "asset" && gate.decidedAt ? `${gate.verdicts.length} ${gate.verdicts.length === 1 ? "Asset" : "Assets"} judged.` : gate.reason }}</p>
    <article v-if="gate.evidence && asDoc" class="doc" aria-label="Spec"><Markdown :text="gate.evidence" /></article>
    <Markdown v-else-if="gate.evidence && (gate.kind === 'spec' || gate.kind === 'conversation' || gate.kind === 'final')" :text="gate.evidence" />
    <details v-else-if="gate.evidence" :open="gate.kind !== 'review' && !nested"><summary>{{ gate.kind === "review" ? "What each side said" : "Evidence" }}</summary><pre>{{ gate.evidence }}</pre></details>
    <p v-if="gate.decidedAt" class="muted">
      <StatusChip :status="gateStatus(gate.decision ?? 'abandon')" /> {{ new Date(gate.decidedAt).toLocaleString() }}
      <span v-if="gate.decidedBy === 'orchestrator'" class="badge autopilot-badge">{{ signature(gate) }}</span>
    </p>
    <p v-if="handBack" class="reco"><strong>{{ handBack.headline }}</strong> <template v-if="handBack.recommendation"><br /><span class="pre">{{ handBack.recommendation }}</span></template></p>
    <pre v-if="gate.feedback">{{ gate.feedback }}</pre>
    <p v-if="gate.reasoning" class="muted"><em>Orchestrator's reasoning:</em> {{ gate.reasoning }}</p>
    <slot />
  </div>
</template>

<style scoped>
.gate-record { display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); }
.gate-record > p { margin: 0; }
.gate-record details summary { cursor: pointer; color: var(--text-muted); }
</style>
