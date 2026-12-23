import "./style.css";
import { createBrowserController, examples, maxCases, maxSeed } from "./browser-controller.ts";
import type { AppState } from "./browser-controller.ts";
import { argumentChangesText, callText, outcomeText, reducedInputCountText, snapshotText } from "../core/format.ts";
import { snapshotEntries, snapshotRecord } from "../core/snapshot.ts";
import type { FindingCategory, RunResult, Snapshot } from "../core/types.ts";
import { createSourceHighlights } from "./source-highlights.ts";
import { createTrialField } from "./trial-field.ts";

function element<T extends Element = HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error("Missing page element " + id);
  return found as unknown as T;
}

const number = new Intl.NumberFormat("en");
const controller = createBrowserController();
const { actions } = controller;
const formFields = {
  before: element<HTMLTextAreaElement>("before"),
  after: element<HTMLTextAreaElement>("after"),
  functionName: element<HTMLInputElement>("function-name"),
  seed: element<HTMLInputElement>("seed"),
  cases: element<HTMLInputElement>("cases"),
};
const fieldNames = ["before", "after", "functionName", "seed", "cases"] as const;
function editor(side: "before" | "after") {
  return { field: formFields[side], highlight: element<HTMLPreElement>(`${side}-highlight`),
    label: element(`${side}-changes`) };
}
const renderSourceHighlights = createSourceHighlights(editor("before"), editor("after"));
formFields.seed.max = String(maxSeed);
formFields.cases.max = String(maxCases);
for (const key of fieldNames) {
  formFields[key].addEventListener("input", () => actions.edit(key, formFields[key].value));
}

const cancel = element<HTMLButtonElement>("cancel");
cancel.addEventListener("click", actions.cancel);
element<HTMLFormElement>("comparison").addEventListener("submit", (event) => {
  event.preventDefault();
  const values = fieldNames.map((key) => [key, formFields[key].value] as const);
  for (const [key, value] of values) actions.edit(key, value);
  actions.run();
});

const exampleLabels: Readonly<Record<string, string>> = {
  "shipping-total": "Empty shopping cart",
  "service-fee": "Service fee threshold",
  "label-initial": "First character",
  "first-priority": "Priority list order",
  "round-offset": "Rounding near zero",
  "require-reference": "Missing reference",
  "active-tags": "Active tags",
  "normalise-label": "Normalising labels",
  "top-scores": "Top scores",
};
const picker = element<HTMLDetailsElement>("example-picker");
const exampleList = element("examples");
let activeExample: HTMLButtonElement | undefined;
for (const { id, label } of examples) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.example = id;
  button.textContent = exampleLabels[id] ?? label;
  button.addEventListener("click", () => {
    activeExample?.removeAttribute("aria-current");
    activeExample = button;
    button.setAttribute("aria-current", "true");
    element("example-name").textContent = button.textContent;
    if (picker.open) {
      picker.open = false;
      picker.querySelector("summary")?.focus();
    }
    actions.loadExample(id);
  });
  item.append(button);
  exampleList.append(item);
}
document.addEventListener("click", (event) => {
  if (picker.open && event.target instanceof Node && !picker.contains(event.target)) picker.open = false;
});
picker.addEventListener("keydown", (event) => {
  if (picker.open && event.key === "Escape") {
    picker.open = false;
    picker.querySelector("summary")?.focus();
  }
});
for (const field of Object.values(formFields)) {
  field.addEventListener("input", () => {
    activeExample?.removeAttribute("aria-current");
    activeExample = undefined;
    element("example-name").textContent = "Choose an example";
  });
}

const status = element("run-status");
const guesses = element("guessed-parameters");
const counts = element("counts");
const triedCount = element("tried-count");
const triedLabel = element("tried-label");
const differenceCount = element("difference-count");
const differenceLabel = element("difference-label");
const finding = element("finding");
const selector = element<HTMLSelectElement>("selected-finding");
const settings = element<HTMLDetailsElement>("run-settings");
const vitest = element<HTMLTextAreaElement>("vitest");
const exportPanel = element("export-panel");
const openExport = element<HTMLButtonElement>("open-export");
const exportStatus = element("export-status");
const trialSection = element<HTMLDetailsElement>("trial-section");
const trialList = element("trials");
type Result = Extract<AppState, { status: "result" }>;
let displayedFindings: Result["findings"] | undefined;
let displayedSelection: Result["findings"][number] | undefined;
let displayedTrials: AppState["trials"] = [];
let renderedCount = 0;
let trialFrame: number | undefined;

const renderField = createTrialField({
  section: element("plot-section"),
  layout: element("result-layout"),
  canvas: element("trial-plot"),
  finding,
  reducedCaption: element("reduced-caption"),
  line: element("connector-line"),
  note: element("plot-note"),
  preview: element("trial-preview"),
  previewLabel: element("preview-label"),
  previewInput: element("preview-input"),
  previewBefore: element("preview-before"),
  previewAfter: element("preview-after"),
  announcement: element("plot-announcement"),
  marks: {
    same: document.querySelector<HTMLElement>(".mark.same")!,
    different: document.querySelector<HTMLElement>(".mark.different")!,
    inconclusive: document.querySelector<HTMLElement>(".mark.inconclusive")!,
  },
}, actions.selectFinding);

selector.addEventListener("change", () => actions.selectFinding(Number(selector.value)));
openExport.addEventListener("click", () => {
  exportPanel.hidden = !exportPanel.hidden;
  openExport.setAttribute("aria-expanded", String(!exportPanel.hidden));
});
element("copy").addEventListener("click", async () => {
  const text = vitest.value;
  const selection = displayedSelection;
  try {
    await navigator.clipboard.writeText(text);
    if (selection === displayedSelection) exportStatus.textContent = "Vitest test copied.";
  } catch {
    if (selection !== displayedSelection) return;
    vitest.focus();
    vitest.select();
    exportStatus.textContent = "Clipboard access is unavailable. Copy the selected text with your usual keyboard shortcut.";
  }
});
element("download").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([vitest.value], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "regression.test.ts";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
  exportStatus.textContent = "Vitest test download started.";
});

function runMessage(state: AppState): string {
  switch (state.status) {
    case "working": {
      const { phase, generatedChecked, generatedTotal } = state.progress;
      if (phase === "preparing") return "Preparing comparison.";
      if (phase === "checking") return `Checking generated inputs. ${generatedChecked} of ${generatedTotal} checked. ${state.inconclusive} inconclusive.`;
      return `${phase === "reducing" ? "Reducing findings" : "Grouping findings"}. ${state.trials.length} inputs tried. ${state.inconclusive} inconclusive.`;
    }
    case "result":
    case "no-finding":
    case "inconclusive": {
      const prefix = state.status === "no-finding" ? "No difference found. "
        : state.status === "inconclusive" ? "All inputs tried were inconclusive. " : "";
      const budget = state.timeoutBudgetExhausted ? " The two-sided timeout budget was reached." : "";
      return prefix + state.countSentence + budget;
    }
    default: return state.message;
  }
}

const findingLabels: Record<FindingCategory, string> = {
  "different-async": "One version returns a promise",
  "different-return": "Different return values",
  "one-throws": "One version throws or rejects",
  "different-throws": "Different errors",
  "different-mutation": "Different argument changes",
  "negative-zero": "Different signs of zero",
  nan: "Return values differ at NaN",
  timeout: "One version timed out",
  "non-deterministic": "Repeated calls gave different outcomes",
};

function entries(value: Snapshot) {
  return new Map(snapshotEntries(snapshotRecord(value)));
}

function renderOutcome(side: "before" | "after", result: RunResult) {
  const target = element(side + "-outcome");
  const text = outcomeText(result);
  if (result.status === "completed" && result.observation.outcome.kind === "throw"
    && snapshotRecord(result.observation.outcome.value)?.type === "error") {
    const split = text.indexOf("(");
    if (split > 0) {
      const message = document.createElement("span");
      message.className = "error-detail";
      message.textContent = text.slice(split);
      target.replaceChildren(text.slice(0, split), message);
      return;
    }
  }
  target.textContent = text;
}

function renderArguments(before: RunResult, after: RunResult, input: Snapshot) {
  const changed = [argumentChangesText(input, before), argumentChangesText(input, after)];
  element("argument-comparison").hidden = !(changed[0]!.length || changed[1]!.length);
  const original = entries(input);
  for (const [side, result] of [["before", before], ["after", after]] as const) {
    const output = element(side + "-arguments");
    if (result.status !== "completed") {
      output.textContent = "Unavailable";
      continue;
    }
    const current = entries(result.observation.argumentsAfter);
    const other = side === "before" ? after : before;
    const otherArgs = other.status === "completed" ? entries(other.observation.argumentsAfter) : original;
    const keys = [...new Set([...original.keys(), ...current.keys(), ...otherArgs.keys()])].sort((a, b) => Number(a) - Number(b));
    output.textContent = keys.flatMap((key) => {
      const value = current.get(key);
      const unchanged = JSON.stringify(original.get(key)) === JSON.stringify(value);
      if (unchanged && JSON.stringify(otherArgs.get(key)) === JSON.stringify(value)) return [];
      return [`argument ${Number(key) + 1} ${unchanged ? "stayed" : "became"} ${value === undefined ? "<hole>" : snapshotText(value)}`];
    }).join("\n") || "No argument changes.";
  }
}

function renderFinding(state: AppState) {
  const result = state.status === "result" ? state : undefined;
  finding.hidden = !result;
  if (displayedFindings !== result?.findings) {
    displayedFindings = result?.findings;
    element("finding-choice").hidden = (displayedFindings?.length ?? 0) < 2;
    selector.replaceChildren(...(displayedFindings ?? []).map((item, index) =>
      new Option(`${index + 1}. ${findingLabels[item.category]} (${reducedInputCountText(item.reducedInputCount)})`, String(index))));
  }

  const selected = result?.findings[result.selectedFinding];
  if (displayedSelection === selected) return;
  displayedSelection = selected;
  exportStatus.textContent = "";
  const available = selected?.vitest.kind === "available";
  const expanded = available && openExport.getAttribute("aria-expanded") === "true";
  openExport.hidden = !available;
  exportPanel.hidden = !selected || (available && !expanded);
  openExport.setAttribute("aria-expanded", String(expanded));
  if (!result || !selected) return;

  selector.value = String(result.selectedFinding);
  element("reduced-input").textContent = callText(result.functionName, selected.reducedInput);
  element("local-minimality").textContent = selected.locallyMinimal
    ? "No simpler input tested kept this difference."
    : "The search could not confirm whether a simpler input keeps this difference.";
  const matching = result.trials.filter((trial) => trial.findingIndex === result.selectedFinding).length;
  const findingCount = element("finding-count");
  findingCount.textContent = `${number.format(matching)} ${matching === 1 ? "trial" : "trials"} in this finding`;
  if (selected.reducedInputCount > 1) {
    const reducedCount = document.createElement("span");
    reducedCount.textContent = " " + reducedInputCountText(selected.reducedInputCount);
    findingCount.append(reducedCount);
  }
  const sameOutcome = selected.before.status === "completed" && selected.before.observation.outcome.kind === "return"
    ? "Same return value" : "Same error";
  let signal = findingLabels[selected.category];
  if (selected.category === "different-mutation") signal = sameOutcome + ". An argument changed.";
  if (selected.category === "one-throws" && selected.before.status === "completed") {
    signal = selected.before.observation.thenable ? "One version rejects" : "One version throws";
  }
  element("finding-signal").textContent = signal;
  renderOutcome("before", selected.before);
  renderOutcome("after", selected.after);
  renderArguments(selected.before, selected.after, selected.reducedInput);
  element("vitest-instructions").textContent = selected.vitest.message;
  element("test-export").hidden = selected.vitest.kind !== "available";
  vitest.value = selected.vitest.kind === "available" ? selected.vitest.text : "";
}

function renderTrials(state: AppState) {
  const { trials } = state;
  if (trials === displayedTrials) return;
  if (trialFrame !== undefined) cancelAnimationFrame(trialFrame);
  trialSection.hidden = trials.length === 0;
  if (trials.length < displayedTrials.length || trials[0] !== displayedTrials[0]) {
    trialList.replaceChildren();
    renderedCount = 0;
  }
  displayedTrials = trials;

  function appendTrials() {
    const fragment = document.createDocumentFragment();
    const batch = trials.slice(renderedCount, renderedCount + 128);
    for (const trial of batch) {
      const item = document.createElement("li");
      let description = trial.category.replaceAll("-", " ");
      if (trial.group.kind === "finding" && (state.status === "result" || state.status === "no-finding")) {
        const { index } = trial.group;
        const predicate = state.groups[index]?.predicate;
        description += ` (group ${index + 1}${predicate ? ", " + predicate : ""})`;
      }
      const code = document.createElement("code");
      code.textContent = snapshotText(trial.input);
      item.append(description + " ", code, trial.reason ? " " + trial.reason : "");
      fragment.append(item);
    }
    trialList.append(fragment);
    renderedCount += batch.length;
    trialFrame = renderedCount < trials.length ? requestAnimationFrame(appendTrials) : undefined;
  }
  appendTrials();
}

controller.subscribe((state) => {
  for (const key of fieldNames) {
    const field = formFields[key];
    if (field.value !== state.input[key]) field.value = state.input[key];
  }
  renderSourceHighlights();
  for (const key of fieldNames) {
    const field = formFields[key];
    const invalid = state.status === "unsupported-input" && state.field === key;
    if (invalid) {
      if (settings.contains(field)) settings.open = true;
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", "run-status");
    } else {
      field.removeAttribute("aria-invalid");
      const changes = key === "before" || key === "after" ? element(`${key}-changes`) : undefined;
      if (changes && !changes.hidden) field.setAttribute("aria-describedby", changes.id);
      else field.removeAttribute("aria-describedby");
    }
  }
  cancel.disabled = state.status !== "working";
  const message = runMessage(state);
  if (status.textContent !== message) status.textContent = message;
  status.classList.toggle("visually-hidden", state.status === "result" && !state.timeoutBudgetExhausted && !state.inconclusive);
  status.toggleAttribute("data-error", state.status === "error" || state.status === "unsupported-input");
  counts.hidden = !state.trials.length;
  const tried = state.trials.length;
  const different = "different" in state ? state.different : state.trials.filter((trial) => trial.result === "different").length;
  triedCount.textContent = number.format(tried);
  triedLabel.textContent = tried === 1 ? "input tried" : "inputs tried";
  differenceCount.textContent = number.format(different);
  differenceLabel.textContent = different === 1 ? "gives a different result" : "give different results";
  differenceCount.parentElement?.classList.toggle("has-difference", different > 0);
  element("plot-title").textContent = "functionName" in state ? state.functionName : "Tried inputs";
  const types = "guessedParameters" in state ? state.guessedParameters : [];
  guesses.hidden = types.length === 0;
  guesses.textContent = types.length ? "Guessed parameter types: " + types.join(", ") : "";
  renderFinding(state);
  renderTrials(state);
  renderField(state);
});

exampleList.querySelector("button")?.click();
