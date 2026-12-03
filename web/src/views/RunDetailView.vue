<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { getJson, postJson, type Project, type RunDetail, type RunNote } from "../api";
import { chatOf } from "../conversation";
import { liveEvents } from "../liveEvents";
import { approveAllOf, draftsFor, gateSummary, isComplete, verdictsOf, waitingKey, type VerdictDraft, type VerdictDrafts } from "../assetGate";
import { accumulate, groupThinking, type LiveKind } from "../liveEventsGrouping";
import { autopilotMeta, canTakeOver } from "../autopilot";
import { classifySummary, indentedIfJson } from "../attemptSummary";
import { consumptionLine, runConsumption, totalLine } from "../consumption";
import { agentLabel, gateTitle, orchestratorDeciding, railOf, runnerLabel, resolveSelection, stepViewOf, tabStatus, type AttemptTab, type FollowUp } from "../runDetail";
import AssetGallery from "../components/AssetGallery.vue";
import ConversationReply from "../components/ConversationReply.vue";
import ErrorState from "../components/ErrorState.vue";
import GateActions from "../components/GateActions.vue";
import TryInCheckout from "../components/TryInCheckout.vue";
import { offersTry } from "../tryCheckout";
import GateRecord from "../components/GateRecord.vue";
import LiveLog from "../components/LiveLog.vue";
import LoadingState from "../components/LoadingState.vue";
import Markdown from "../components/Markdown.vue";
import RemarkList from "../components/RemarkList.vue";
import StatusChip from "../components/StatusChip.vue";
import StepRail from "../components/StepRail.vue";
import { attemptStatus, checkStatus, gateStatus, runStatus, stepStatus, verdictStatus } from "../status";

const props = defineProps<{ id: number }>();
const route = useRoute();
const router = useRouter();

const run = ref<RunDetail | null>(null);
const projects = ref<Project[]>([]);
const project = computed(() => projects.value.find((p) => p.id === run.value?.projectId));
const projectName = computed(() => project.value?.name ?? "");
/** The Project's own checkout, where a Gate offers to try the Run. */
const projectPath = computed(() => project.value?.localPath ?? "");
const error = ref("");
/** Why the Run could not load (a failed action stays in `error`, above the Run). */
const loadError = ref("");

async function load() {
  try {
    run.value = await getJson(`/api/runs/${props.id}`);
    loadError.value = "";
  } catch (e: any) {
    loadError.value = e.message;
  }
}

/** The kept Run Note the human opened (clicking it again closes it). */
const note = ref<RunNote | null>(null);
async function openNote(path: string) {
  if (note.value?.path === path) return void (note.value = null);
  try {
    note.value = await getJson(`/api/runs/${props.id}/notes?path=${encodeURIComponent(path)}`);
  } catch (e: any) {
    error.value = e.message;
  }
}

const takingOver = ref(false);
async function takeOver() {
  if (!window.confirm("Take this Run over? The Orchestrator stops deciding its Gates for good; the open Gate waits for you.")) return;
  takingOver.value = true;
  error.value = "";
  try {
    run.value = await postJson(`/api/runs/${props.id}/take-over`, {});
  } catch (e: any) {
    error.value = e.message;
  } finally {
    takingOver.value = false;
  }
}

const abandoning = ref(false);
const OVER = ["merged", "closed", "abandoned"];
async function abandon() {
  if (!window.confirm("Abandon this Run? Its pull request is closed, and its worktree and branches are removed.")) return;
  abandoning.value = true;
  error.value = "";
  try {
    run.value = await postJson(`/api/runs/${props.id}/abandon`, {});
  } catch (e: any) {
    error.value = e.message;
  } finally {
    abandoning.value = false;
  }
}

// ---- The Step in view: the URL keeps it (`?step=`), so a refresh or a shared link lands on the same Step ----
const rail = computed(() => (run.value ? railOf(run.value) : []));
const wanted = computed(() => (typeof route.query.step === "string" ? route.query.step : null));
const selected = computed(() => (run.value ? resolveSelection(rail.value, wanted.value, run.value) : ""));
const view = computed(() => (run.value ? stepViewOf(run.value, selected.value) : null));
function select(key: string) {
  router.replace({ query: { ...route.query, step: key } });
}

const openGates = computed(() => run.value?.gates.filter((g) => !g.decidedAt) ?? []);
const gateDeciding = (g: (typeof openGates.value)[number]) => !!run.value && orchestratorDeciding(g, run.value);
const headerStatus = computed(() => {
  if (run.value && openGates.value.some((g) => gateDeciding(g))) return { kind: "waiting" as const, glyph: "●" as const, label: "The Orchestrator is deciding…" };
  return run.value ? runStatus(run.value.state) : runStatus("running");
});
const stepName = (stepId: string | null) => rail.value.find((r) => r.key === stepId)?.label ?? null;
/** The Step labelled in the Gate bar's link: shown only when it is not the Step in view. */
const gateElsewhere = (stepId: string | null) => (stepId && stepId !== selected.value && rail.value.some((r) => r.key === stepId) ? stepId : null);

/** The running Step's latest events, newest last. Thinking events are uncapped; real events are capped at LIVE_LINES. */
const live = ref<{ attemptId: number; kind: LiveKind; summary: string; at: string }[]>([]);
const LIVE_LINES = 100;
/** An attempt's latest events: two Reviewers run side by side, each with its own. */
const liveOf = (attemptId: number | undefined) => groupThinking(live.value.filter((l) => l.attemptId === attemptId));

/** The Output tab the human picked; none picked shows the latest. Picking another Step forgets it. */
const pickedTab = ref<number | null>(null);
watch(selected, () => (pickedTab.value = null));
const shownTab = computed(() => view.value?.tabs.find((t) => t.key === pickedTab.value) ?? view.value?.tabs[0] ?? null);
/** The Orchestrator's calls have no tab: their live events show above the tabs. */
const runningInTabs = computed(() => !!view.value?.tabs.some((t) => t.rows.some((r) => r.attempt.id === view.value?.running?.id)));
/** Arrow keys move along the tabs, as a tablist does. */
function stepTab(from: AttemptTab, by: number, list: HTMLElement) {
  const tabs = view.value?.tabs ?? [];
  const next = tabs[(tabs.indexOf(from) + by + tabs.length) % tabs.length];
  if (!next) return;
  pickedTab.value = next.key;
  list.querySelector<HTMLElement>(`[data-tab="${next.key}"]`)?.focus();
}
const followUpKey = (f: FollowUp) => `${f.kind}-${f.kind === "check" ? f.check.id : f.kind === "review" ? f.review.id : f.gate.id}`;
const assetName = (id: number) => run.value?.assets.find((a) => a.id === id)?.name ?? "the Asset";
/** For an `assets` Run: how far the batch is, and the Asset the Artist is drawing now. */
const DRAWN = ["waiting", "approved"];
const drawnCount = computed(() => run.value?.assets.filter((a) => DRAWN.includes(a.status)).length ?? 0);
const runningAttempt = computed(() => run.value?.attempts.find((a) => a.status === "running"));
const drawing = computed(() => run.value?.assets.find((a) => a.id === runningAttempt.value?.assetId));
const showAssets = computed(() => !!run.value?.assets.length && !!view.value && (view.value.step.type === "artist" || view.value.gates.some((g) => g.kind === "asset")));
const turns = computed(() => (run.value && view.value?.step.type === "conversation" ? run.value.conversation.filter((t) => t.stepId === view.value!.step.id) : []));
const openConversation = computed(() => (view.value?.openGate?.kind === "conversation" ? view.value.openGate : null));
const openSpec = computed(() => (view.value?.openGate?.kind === "spec" ? view.value.openGate : null));
const agentName = (stepId: string) => (run.value?.steps.find((s) => s.id === stepId)?.detail ?? "Agent").replace(/^./, (c) => c.toUpperCase());
const chat = computed(() => (view.value ? chatOf(turns.value, agentName(view.value.step.id)) : []));
/** The Feedback typed beside the spec: the Gate bar's "Reject with Feedback" sends it; it starts empty at each Spec Gate. */
const specFeedback = ref("");
watch(() => openSpec.value?.id, () => (specFeedback.value = ""));
/** The Asset Gate's Verdicts, one per Asset waiting (all approving at first): the gallery edits them, the Gate bar sends them. */
const openAssetGate = computed(() => openGates.value.find((g) => g.kind === "asset" && g.actions.includes("judge")) ?? null);
const drafts = ref<VerdictDrafts>({});
watch(() => (run.value ? waitingKey(run.value.assets) : ""), () => (drafts.value = draftsFor(run.value?.assets ?? [])), { immediate: true });
const setVerdict = (assetId: number, patch: Partial<VerdictDraft>) => {
  const d = drafts.value[assetId];
  if (d) Object.assign(d, patch);
};
const summary = computed(() => gateSummary(drafts.value));
const judge = computed(() => ({ send: verdictsOf(drafts.value), approveAll: approveAllOf(drafts.value), ready: isComplete(drafts.value), label: summary.value.send }));
const time = (d: string) => new Date(d).toLocaleTimeString();

let stopFollowing: () => void;
onMounted(() => {
  load();
  getJson<Project[]>("/api/projects").then(
    (all) => (projects.value = all),
    () => {}, // the Project's name is a convenience in the header
  );
  stopFollowing = liveEvents.follow((u) => {
    if (u.type === "quota" || u.runId !== props.id) return;
    if (u.type === "changed") return void load();
    live.value = accumulate(live.value, { attemptId: u.attemptId, kind: u.kind, summary: u.summary, at: new Date().toLocaleTimeString() }, LIVE_LINES);
  }, load);
});
onUnmounted(() => stopFollowing?.());
</script>

<template>
  <ErrorState v-if="loadError && !run" title="Could not load this Run" text="The Forgequor server did not answer. Check that it is running, then retry." :details="loadError" @retry="load" />
  <LoadingState v-else-if="!run" what="the Run" />
  <div v-else class="run-detail">
    <div class="head">
      <div>
        <div class="crumbs"><router-link to="/runs">Runs</router-link> / <template v-if="projectName">{{ projectName }} / </template>#{{ run.id }}</div>
        <h1>{{ run.title }}</h1>
        <div class="meta">
          <span>Workflow <b>{{ run.workflow }}</b></span>
          <span v-if="projectName">Project <b>{{ projectName }}</b></span>
          <span v-if="run.branch">Branch <b class="mono">{{ run.branch }}</b></span>
          <span v-if="run.baseBranch">Base branch <b class="mono">{{ run.baseBranch }}</b></span>
          <span v-if="run.prUrl">Pull request <a :href="run.prUrl" target="_blank" rel="noopener">#{{ run.prNumber }}</a></span>
          <span>Iteration <b>{{ run.iteration }}</b></span>
          <span v-if="run.review">Review <b>{{ run.review }}</b></span>
          <span v-if="autopilotMeta(run)">Autopilot <b>{{ autopilotMeta(run) }}</b></span>
          <span v-if="run.trackerRef">Tracker <b>{{ run.trackerRef }}</b></span>
          <span>Started <b>{{ new Date(run.createdAt).toLocaleString() }}</b></span>
          <span v-for="t in runConsumption(run.attempts)" :key="t.runner" class="consumption">Consumption <b>{{ totalLine(t) }}</b></span>
        </div>
      </div>
      <div class="head-side">
        <StatusChip :status="headerStatus" />
        <button v-if="canTakeOver(run)" type="button" class="btn" :disabled="takingOver" @click="takeOver">Take over</button>
        <button v-if="!OVER.includes(run.state) && !openGates.some((g) => g.actions.includes('abandon'))" type="button" class="btn btn-danger" :disabled="abandoning" @click="abandon">Abandon Run</button>
      </div>
    </div>
    <p v-if="error || loadError" class="error" role="alert">{{ error || loadError }}</p>
    <p v-if="run.state === 'paused' && run.resumeAt" class="muted">
      The Runner's Quota is used up. This Run restarts its current Step after {{ new Date(run.resumeAt).toLocaleString() }}.
    </p>
    <details class="task">
      <summary>Task</summary>
      <pre>{{ run.task }}</pre>
      <p v-if="run.branch" class="muted">
        <template v-if="!run.archivedAt">Worktree <code>{{ run.worktreePath }}</code></template>
        <template v-else>Archived {{ new Date(run.archivedAt).toLocaleString() }}: the worktree is removed, see the pull request for the files.</template>
      </p>
    </details>

    <div v-if="openGates.length" class="gates" role="region" aria-label="Gate actions">
      <div v-for="g in openGates" :key="g.id" class="gate">
        <div class="why">
          <div v-if="gateDeciding(g)" class="deciding-banner">
            <StatusChip :status="{ kind: 'waiting', glyph: '●', label: 'The Orchestrator is deciding…' }" />
            <span class="badge autopilot-badge">Autopilot</span>
          </div>
          <strong>{{ gateTitle(g) }}</strong>
          <template v-if="g === openAssetGate">
            {{ summary.assets }}. You give one Verdict per Asset; the Artist redoes only the rejected ones.
            <span v-if="summary.missing" class="muted">{{ summary.missing }} rejected without Feedback.</span>
          </template>
          <template v-else>{{ g.reason }}</template>
          <button v-if="gateElsewhere(g.stepId)" type="button" class="link" @click="select(gateElsewhere(g.stepId)!)">Show the {{ stepName(g.stepId) }} Step</button>
          <details v-if="g.evidence && !stepName(g.stepId)"><summary>Evidence</summary><pre>{{ g.evidence }}</pre></details>
          <TryInCheckout v-if="projectPath && offersTry(run, g)" :local-path="projectPath" :branch="run.branch!" />
        </div>
        <div class="gate-decide">
          <p v-if="gateDeciding(g)" class="muted deciding-note">You may still decide — your choice wins.</p>
          <GateActions :gate="g" :held="g.kind === 'spec' ? specFeedback : undefined" :judge="g === openAssetGate ? judge : undefined" @decided="load" />
        </div>
      </div>
    </div>

    <div class="layout">
      <StepRail :rail="rail" :selected="selected" @select="select" />

      <section v-if="view" class="panel" role="tabpanel" :aria-label="`Step detail: ${view.item.label}`">
        <div class="panel-head">
          <h2>{{ view.item.label }}</h2>
          <StatusChip :status="view.item.status" />
          <span v-if="view.item.runner" class="runner">{{ runnerLabel(view.item) }}</span>
          <span class="muted note">{{ view.item.note }}</span>
        </div>

        <div v-if="view.remarks?.recommendation && view.openGate" class="reco"><strong>Consolidator's recommendation.</strong> {{ view.remarks.recommendation }}</div>

        <div v-if="view.remarks">
          <h2>Remarks</h2>
          <RemarkList :table="view.remarks" />
        </div>

        <GateRecord v-for="g in view.gates.filter((x) => x !== openConversation)" :key="g.id" :gate="g" :as-doc="g === openSpec">
          <div v-if="g === openSpec && g.actions.includes('reject')" class="field">
            <label for="spec-feedback">Feedback <span class="muted opt">(used only if you reject)</span></label>
            <textarea id="spec-feedback" v-model="specFeedback" class="feedback" placeholder="What should change?" />
          </div>
        </GateRecord>

        <div v-if="showAssets">
          <h2>Assets</h2>
          <p class="progress muted" aria-label="Progress">
            {{ drawnCount }} of {{ run.assets.length }} drawn<span v-if="drawing"> · the Artist is drawing <strong>{{ drawing.name }}</strong> (Asset {{ drawing.position + 1 }}, attempt {{ runningAttempt?.attempt }})</span>
          </p>
          <AssetGallery :run-id="run.id" :iteration="run.iteration" :assets="run.assets" :files-removed="!!run.archivedAt" :judging="!!openAssetGate" :drafts="drafts" @verdict="setVerdict" />
        </div>

        <div v-if="turns.length || openConversation" class="conversation">
          <h2>Conversation</h2>
          <div v-if="turns.length" class="chat" role="log" aria-live="polite" :aria-label="`Conversation with the ${agentName(view.step.id)}`">
            <div v-for="m in chat" :key="m.id" class="msg" :class="m.author">
              <div class="who">{{ m.who }}<span v-if="m.badge" class="badge">{{ m.badge }}</span></div>
              <template v-if="m.round?.questions.length">
                <Markdown v-if="m.round.intro" :text="m.round.intro" />
                <div v-for="q in m.round.questions" :key="q.number" class="q">
                  <b>Q{{ q.number }}</b>
                  <Markdown :text="q.text" />
                  <div v-if="q.recommendation" class="rec"><Markdown :text="q.recommendation" /></div>
                </div>
              </template>
              <Markdown v-else :text="m.body" />
            </div>
          </div>
          <ConversationReply v-if="openConversation" :gate="openConversation" @decided="load" />
        </div>

        <div v-if="view.step.type === 'checks'">
          <h2>Checks</h2>
          <p v-if="!run.checks.length" class="muted">None ran.</p>
          <ul class="plain">
            <li v-for="c in run.checks" :key="c.id">
              <code>{{ c.command }}</code> <span class="muted">· iteration {{ c.iteration }} · attempt {{ c.attempt }}</span> <StatusChip :status="checkStatus(c.exitStatus)" />
              <pre v-if="c.output.trim()">{{ c.output }}</pre>
            </li>
          </ul>
        </div>

        <div v-if="view.feedback.length">
          <h2>Feedback</h2>
          <ul class="plain" aria-label="Feedback">
            <li v-for="i in view.feedback" :key="i.number"><span class="muted">Iteration {{ i.number }}</span><pre>{{ i.feedback }}</pre></li>
          </ul>
        </div>

        <div v-if="view.running && !runningInTabs">
          <h2>Live events</h2>
          <LiveLog :lines="liveOf(view.running.id)" />
        </div>

        <div v-if="view.tabs.length">
          <h2>Output</h2>
          <div class="tabs" role="tablist" aria-label="Attempts, the latest first">
            <button
              v-for="t in view.tabs"
              :id="`tab-${t.key}`"
              :key="t.key"
              type="button"
              role="tab"
              class="tab"
              :data-tab="t.key"
              :aria-selected="t === shownTab"
              :aria-controls="`tabpanel-${t.key}`"
              :tabindex="t === shownTab ? 0 : -1"
              @click="pickedTab = t.key"
              @keydown.right.prevent="stepTab(t, 1, ($event.currentTarget as HTMLElement).parentElement!)"
              @keydown.left.prevent="stepTab(t, -1, ($event.currentTarget as HTMLElement).parentElement!)"
            >
              {{ t.label }} <StatusChip :status="tabStatus(t)" />
            </button>
          </div>
          <div v-if="shownTab" :id="`tabpanel-${shownTab.key}`" role="tabpanel" :aria-labelledby="`tab-${shownTab.key}`" class="tabpanel">
            <section v-for="{ attempt: a, review: r, said } in shownTab.rows" :key="a.id" class="attempt">
              <p class="attempt-head">
                <strong v-if="view.step.type === 'review'">{{ agentLabel(a.step, run.review === "solo") }}</strong>
                <StatusChip :status="attemptStatus(a.status)" />
                <template v-if="r"><StatusChip :status="verdictStatus(r.verdict)" /><span v-if="r.final" class="badge">final</span></template>
                <span class="muted">{{ time(a.startedAt) }}<span v-if="a.endedAt"> → {{ time(a.endedAt) }}</span></span>
                <span v-if="consumptionLine(a.consumption)" class="muted consumption">{{ consumptionLine(a.consumption) }}</span>
              </p>
              <LiveLog v-if="a.status === 'running'" :lines="liveOf(a.id)" />
              <pre v-if="a.error">{{ a.error }}</pre>
              <!-- A refused attempt has both: why Forgequor did not keep its work, and what the Agent said it did. -->
              <template v-if="said">
                <pre v-if="classifySummary(said).kind === 'json'">{{ indentedIfJson(said) }}</pre>
                <Markdown v-else :text="said" />
              </template>
              <pre v-else-if="r">{{ r.body }}</pre>
            </section>
            <div v-if="shownTab.followUps.length" class="followed">
              <h3>What followed</h3>
              <template v-for="f in shownTab.followUps" :key="followUpKey(f)">
                <GateRecord v-if="f.kind === 'gate'" :gate="f.gate" nested />
                <div v-else-if="f.kind === 'check'" class="follow">
                  <h3>Check failed <span class="n">Iteration {{ f.check.iteration }}</span></h3>
                  <p><code>{{ f.check.command }}</code> <StatusChip :status="checkStatus(f.check.exitStatus)" /></p>
                  <details v-if="f.check.output.trim()"><summary>Output</summary><pre>{{ f.check.output }}</pre></details>
                </div>
                <div v-else-if="f.kind === 'review'" class="follow">
                  <h3>Review asked for changes <span class="n">Iteration {{ f.review.iteration }} · attempt {{ f.review.attempt }}</span></h3>
                  <details><summary>{{ agentLabel(f.review.author, run.review === "solo") }}'s Review</summary><pre>{{ f.review.body }}</pre></details>
                </div>
                <div v-else class="follow">
                  <h3>{{ gateTitle(f.gate) }} <span class="n">Iteration {{ f.gate.iteration }}</span></h3>
                  <p><StatusChip :status="gateStatus('reject')" /> {{ assetName(f.verdict.assetId) }}</p>
                  <pre v-if="f.verdict.feedback">{{ f.verdict.feedback }}</pre>
                </div>
              </template>
            </div>
          </div>
        </div>
        <p v-else-if="!view.gates.length && !view.remarks && !turns.length && view.step.type !== 'checks'" class="muted">Nothing to show for this Step yet.</p>

        <div v-if="view.seats.length">
          <h2>Seats used</h2>
          <ul class="plain seats" aria-label="Seats used">
            <li v-for="s in view.seats" :key="`${s.agent}-${s.runner}-${s.model}-${s.effort}`">
              {{ s.agent }} <span class="runner">{{ runnerLabel(s) }}</span>
              <span class="muted"> · {{ s.attempts }} {{ s.attempts === 1 ? "attempt" : "attempts" }}</span>
            </li>
          </ul>
        </div>

        <div v-if="run.runNotes.length">
          <h2>Run Notes</h2>
          <p class="muted">Kept from the removed worktree.</p>
          <ul class="plain" aria-label="Run Notes">
            <li v-for="n in run.runNotes" :key="n.path">
              <a href="#" @click.prevent="openNote(n.path)"><code>{{ n.path }}</code></a>
              <span class="muted"> · {{ n.size }} bytes</span>
              <template v-if="note?.path === n.path">
                <Markdown v-if="/\.(md|markdown)$/i.test(n.path)" :text="note.content" />
                <pre v-else>{{ note.content }}</pre>
              </template>
            </li>
          </ul>
        </div>
      </section>
    </div>
  </div>
</template>

<style>
/* The Run detail needs the width the rail and the panel share: lift the shell's reading-width cap for it. */
.app .content:has(.run-detail) { max-width: none; }
/* Shared with the Gate records and the live log, which are components of their own. */
.run-detail h2 { font: 700 var(--fs-sm) var(--font-brand); letter-spacing: 0.1em; text-transform: uppercase; color: var(--ice-blue); margin: 0 0 var(--sp-3); }
.run-detail h2 .n { color: var(--action); margin-left: 0.4rem; letter-spacing: 0.04em; text-transform: none; font-family: var(--font-ui); font-weight: 500; }
.run-detail h3 { font: 700 var(--fs-xs) var(--font-brand); letter-spacing: 0.1em; text-transform: uppercase; color: var(--steel-grey); margin: 0; }
.run-detail h3 .n { color: var(--action); margin-left: 0.4rem; letter-spacing: 0.04em; text-transform: none; font-family: var(--font-ui); font-weight: 500; }
.run-detail pre { white-space: pre-wrap; background: rgb(8 15 25 / 0.7); border: 1px solid var(--border); padding: var(--sp-3); border-radius: var(--radius-md); margin: var(--sp-2) 0 0; font: var(--fs-xs)/1.6 var(--font-mono); color: var(--text); }
.run-detail .reco { border-radius: var(--radius-md); padding: var(--sp-4); border: 1px solid rgb(56 189 248 / 0.45); background: rgb(56 189 248 / 0.08); font-size: var(--fs-sm); box-shadow: 0 0 20px rgb(56 189 248 / 0.12); }
.run-detail .reco strong { color: var(--ai); }
.run-detail .doc { max-width: 46rem; font-size: var(--fs-md); line-height: 1.65; }
</style>

<style scoped>
.run-detail { display: flex; flex-direction: column; gap: var(--sp-5); }
.crumbs { font-size: var(--fs-sm); color: var(--text-muted); margin-bottom: var(--sp-1); }
.head { display: flex; align-items: flex-start; justify-content: space-between; gap: var(--sp-4); flex-wrap: wrap; }
.head-side { display: flex; align-items: center; gap: var(--sp-3); }
h1 { font: 700 var(--fs-xl)/1.2 var(--font-brand); letter-spacing: 0.03em; }
.meta { margin-top: var(--sp-2); display: flex; gap: var(--sp-4); flex-wrap: wrap; font-size: var(--fs-xs); color: var(--text-muted); }
.meta b { color: var(--ice-blue); font-weight: 500; }
.run-detail p { margin: 0; }
.task { font-size: var(--fs-sm); color: var(--text-muted); }
.task summary { cursor: pointer; }

/* Gate bar: fixed at the top of the content while a Gate is open */
.gates { position: sticky; top: 0; z-index: 2; display: flex; flex-direction: column; gap: var(--sp-2); }
.gate { border: 1px solid var(--action); border-radius: var(--radius-lg); padding: var(--sp-4) var(--sp-5); background: linear-gradient(90deg, rgb(255 140 36 / 0.16), rgb(16 29 45 / 0.97)); box-shadow: 0 0 28px rgb(255 140 36 / 0.18); display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; max-height: 70vh; overflow-y: auto; }
.gate .why { flex: 1; min-width: 18rem; font-size: var(--fs-sm); }
.gate strong { font: 700 var(--fs-sm) var(--font-brand); letter-spacing: 0.06em; color: var(--molten-gold); display: block; margin-bottom: 2px; text-transform: uppercase; }
.link { background: none; border: 0; padding: 0; margin-left: var(--sp-2); color: var(--link); font: inherit; font-size: var(--fs-xs); cursor: pointer; text-decoration: underline; }
.gate details { font-size: var(--fs-xs); }
.gate-decide { display: flex; flex-direction: column; align-items: flex-end; gap: var(--sp-2); }
.deciding-banner { display: flex; align-items: center; gap: var(--sp-2); margin-bottom: var(--sp-2); }
.deciding-note { font-size: var(--fs-xs); }

.layout { display: grid; grid-template-columns: 290px minmax(0, 1fr); gap: var(--sp-6); align-items: start; }
.panel { background: linear-gradient(180deg, rgb(23 40 61 / 0.85), rgb(16 29 45 / 0.85)); border: 1px solid var(--border-strong); border-radius: var(--radius-lg); padding: var(--sp-5); display: flex; flex-direction: column; gap: var(--sp-5); box-shadow: 0 0 0 1px rgb(56 189 248 / 0.06), 0 12px 40px rgb(0 0 0 / 0.35); min-width: 0; }
.panel-head { display: flex; align-items: center; gap: var(--sp-3); flex-wrap: wrap; }
.run-detail .panel-head h2 { margin: 0; font-size: var(--fs-md); }
.note { font-size: var(--fs-xs); }
.plain { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: var(--sp-3); font-size: var(--fs-sm); }
.plain li { background: none; padding: 0; margin: 0; }
.seats .runner { margin-left: var(--sp-2); }
/* Output: one tab per attempt, the latest first */
.tabs { display: flex; flex-wrap: wrap; gap: var(--sp-2); border-bottom: 1px solid var(--border-strong); padding-bottom: var(--sp-2); }
.tab { display: inline-flex; align-items: center; gap: var(--sp-2); background: rgb(8 15 25 / 0.55); border: 1px solid var(--border); border-radius: var(--radius-md); padding: var(--sp-1) var(--sp-3); color: var(--text-muted); font: var(--fs-xs) var(--font-ui); cursor: pointer; }
.tab[aria-selected="true"] { color: var(--text); border-color: var(--ai); box-shadow: 0 0 12px rgb(56 189 248 / 0.2); }
.tab:focus-visible { outline: 2px solid var(--ai); outline-offset: 2px; }
.tabpanel { display: flex; flex-direction: column; gap: var(--sp-4); padding-top: var(--sp-4); }
.attempt { display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); }
.attempt + .attempt { border-top: 1px solid var(--border); padding-top: var(--sp-4); }
.attempt-head { display: flex; align-items: center; gap: var(--sp-2); flex-wrap: wrap; }
.followed { display: flex; flex-direction: column; gap: var(--sp-4); border-left: 2px solid var(--action); padding-left: var(--sp-4); }
.follow { display: flex; flex-direction: column; gap: var(--sp-2); font-size: var(--fs-sm); }
.follow details summary { cursor: pointer; color: var(--text-muted); }
.chat { display: flex; flex-direction: column; gap: var(--sp-4); }
.msg { max-width: 46rem; border-radius: var(--radius-lg); padding: var(--sp-4) var(--sp-5); font-size: var(--fs-sm); border: 1px solid var(--border); }
.msg .who { font: 700 var(--fs-xs) var(--font-brand); letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: var(--sp-2); display: flex; gap: var(--sp-2); align-items: center; }
.msg.agent { background: rgb(56 189 248 / 0.07); border-color: rgb(56 189 248 / 0.35); align-self: flex-start; }
.msg.agent .who { color: var(--ai); }
.msg.human { background: rgb(255 140 36 / 0.08); border-color: rgb(255 140 36 / 0.4); align-self: flex-end; }
.msg.human .who { color: var(--action); justify-content: flex-end; }
.q { margin-top: var(--sp-3); }
.q b { display: block; }
.q .rec { color: var(--ice-blue); margin-top: 2px; display: flex; gap: var(--sp-2); }
.q .rec::before { content: "➡"; }
.conversation { display: flex; flex-direction: column; gap: var(--sp-4); }
.field { display: flex; flex-direction: column; gap: var(--sp-2); }
.field > label { font-size: var(--fs-sm); font-weight: 600; }
.field .opt { font-weight: 400; }
.feedback { width: 100%; min-height: 4.5rem; background: var(--bg); color: var(--text); border: 1px solid var(--border-strong); border-radius: var(--radius-md); padding: 0.7rem; font: var(--fs-sm) var(--font-ui); resize: vertical; }
.feedback:focus-visible { outline: 2px solid var(--ai); outline-offset: 2px; }
.badge { padding: 0 0.45rem; border-radius: 999px; background: var(--ai); color: var(--bg); font-size: var(--fs-xs); font-weight: 700; letter-spacing: 0.02em; text-transform: none; }
</style>
