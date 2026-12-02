<script setup lang="ts">
import { computed } from "vue";
import { neighbour, runnerLabel, type RailItem, type RailLoop } from "../runDetail";

/**
 * The Run's Steps as a rail (run-detail.html), read like "What will happen": state dot, name, Iteration, Runner, the Steps
 * that wait for the human standing out, each loop with how close its next Escalation is; sub-Steps indented. Selecting a
 * Step is the parent's business.
 */
const props = defineProps<{ rail: RailItem[]; selected: string }>();
const emit = defineEmits<{ select: [key: string] }>();

/** How far the lit line runs: down to the last Step that has started. */
const lit = computed(() => {
  let last = -1;
  props.rail.forEach((r, i) => {
    if (r.mark !== "idle") last = i;
  });
  return props.rail.length ? Math.round(((last + 1) / props.rail.length) * 100) : 0;
});

/** "↩ Developer 2 / 3"; near when the next rejection escalates, spent once the passes reached the limit (it escalated). */
const loopText = ({ to, limit }: RailLoop) => `↩ ${to}${limit ? ` ${limit.counted} / ${limit.max}` : ""}`;
const loopState = ({ limit }: RailLoop) => (!limit ? "" : limit.counted >= limit.max ? "spent" : limit.counted + 1 >= limit.max ? "near" : "");
const loopTitle = ({ limit }: RailLoop) =>
  limit ? "Passes counted since the last fresh budget; one below the limit, the next rejection opens an Escalation" : "Rejecting here sends the Run back";

function onKey(e: KeyboardEvent) {
  const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
  if (!by) return;
  e.preventDefault();
  const key = neighbour(props.rail, props.selected, by);
  emit("select", key);
  (e.currentTarget as HTMLElement).querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
}
</script>

<template>
  <ol class="rail" role="tablist" aria-label="Steps" aria-orientation="vertical" :style="{ '--rail': `linear-gradient(180deg, var(--ai), var(--ai) ${lit}%, var(--border) ${lit}%)` }" @keydown="onKey">
    <li
      v-for="r in rail"
      :key="r.key"
      :data-key="r.key"
      role="tab"
      :class="[r.mark, { sub: r.sub, human: r.human }]"
      :aria-selected="r.key === selected"
      :tabindex="r.key === selected ? 0 : -1"
      @click="emit('select', r.key)"
      @keydown.enter.space.prevent="emit('select', r.key)"
    >
      <span class="what">
        {{ r.label }}<template v-if="r.conditional"> <small>if Assets</small></template> <small>{{ r.note }} · {{ r.status.label }}</small>
        <span v-if="r.runner || r.human" class="used">{{ [runnerLabel(r), r.human ? "you" : ""].filter(Boolean).join(" · ") }}</span>
        <span v-if="r.loop" class="loop" :class="loopState(r.loop)" :title="loopTitle(r.loop)">{{ loopText(r.loop) }}</span>
      </span>
    </li>
  </ol>
</template>

<style scoped>
.rail { position: relative; padding: 0 0 0 28px; list-style: none; margin: 0; }
.rail::before { content: ""; position: absolute; left: 9px; top: 6px; bottom: 6px; width: 2px; background: var(--rail); box-shadow: 0 0 8px rgb(56 189 248 / 0.5); }
.rail li { position: relative; padding: 0.42rem 0.6rem; margin: 0 0 2px; background: none; border-radius: var(--radius-md); font-size: var(--fs-sm); display: flex; justify-content: space-between; align-items: center; gap: var(--sp-2); cursor: pointer; }
.rail li:hover { background: var(--surface); }
.rail li::before { content: ""; position: absolute; left: -24px; top: 50%; width: 10px; height: 10px; transform: translateY(-50%); border-radius: 50%; background: var(--st-ok); box-shadow: 0 0 8px var(--st-ok); }
.rail li.idle::before { background: var(--bg); border: 2px solid var(--border-strong); box-shadow: none; }
.rail li.bad::before { background: var(--st-bad); box-shadow: 0 0 8px var(--st-bad); }
.rail li.run::before { background: var(--ai); box-shadow: 0 0 12px 2px rgb(56 189 248 / 0.7); }
.rail li.wait::before { background: var(--action); width: 14px; height: 14px; left: -26px; box-shadow: 0 0 16px 3px rgb(255 140 36 / 0.7); }
.rail li.human { border: 1px solid rgb(255 140 36 / 0.45); background: rgb(255 140 36 / 0.06); }
.rail li.human .used { color: var(--molten-gold); }
.loop { display: block; margin-top: 2px; color: var(--text-muted); font: var(--fs-xs)/1.3 var(--font-mono); }
.loop.near { color: var(--action); }
.loop.spent { color: var(--st-bad); }
.rail li.sub { margin-left: 1rem; font-size: var(--fs-xs); }
.rail li[aria-selected="true"] { background: linear-gradient(90deg, rgb(255 140 36 / 0.16), transparent); color: var(--text); }
.rail li:focus-visible { outline: 2px solid var(--ai); outline-offset: 1px; }
.rail small { color: var(--text-muted); margin-left: 0.4rem; }
.what { min-width: 0; }
.used { display: block; margin-top: 2px; color: var(--text-muted); font: var(--fs-xs)/1.3 var(--font-mono); overflow-wrap: anywhere; }
</style>
