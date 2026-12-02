<script setup lang="ts">
import { computed, ref } from "vue";
import { tryCommands } from "../tryCheckout";

/** The commands that put the Project's own checkout (`localPath`) on the Run's `branch` and back, ready to copy. */
const props = defineProps<{ localPath: string; branch: string }>();

const commands = computed(() => tryCommands(props.localPath, props.branch));
const copied = ref<"tryIt" | "back" | null>(null);

async function copy(which: "tryIt" | "back") {
  try {
    await navigator.clipboard.writeText(commands.value[which]);
    copied.value = which;
    setTimeout(() => (copied.value = copied.value === which ? null : copied.value), 1500);
  } catch {
    copied.value = null; // the text stays selectable
  }
}
</script>

<template>
  <details class="try" @click.stop>
    <summary>Try it in your checkout</summary>
    <p class="muted">
      Your game engine opens your usual project, with no new import. The Run's worktree holds its branch, so your checkout takes it detached.
    </p>
    <div class="cmd">
      <span class="label">Try the Run (stops if your checkout has changes or new files)</span>
      <pre>{{ commands.tryIt }}</pre>
      <button type="button" class="btn btn-ghost" aria-label="Copy the command to try the Run" @click="copy('tryIt')">{{ copied === "tryIt" ? "Copied" : "Copy" }}</button>
    </div>
    <div class="cmd">
      <span class="label">Back to your branch, run once (throws away the edits the editor re-saved; new files it made stay)</span>
      <pre>{{ commands.back }}</pre>
      <button type="button" class="btn btn-ghost" aria-label="Copy the command to go back" @click="copy('back')">{{ copied === "back" ? "Copied" : "Copy" }}</button>
    </div>
  </details>
</template>

<style scoped>
.try { margin-top: var(--sp-2); }
.try p { margin: var(--sp-1) 0; }
.cmd { display: grid; grid-template-columns: 1fr auto; gap: 2px var(--sp-2); align-items: center; margin-top: var(--sp-2); }
.cmd .label { grid-column: 1 / -1; color: var(--text-muted, inherit); }
.cmd pre { margin: 0; overflow-x: auto; white-space: pre; font-family: var(--font-mono, monospace); font-size: var(--fs-xs); padding: var(--sp-1) var(--sp-2); border-radius: var(--radius-sm, 4px); background: rgb(8 15 25 / 0.7); }
</style>
