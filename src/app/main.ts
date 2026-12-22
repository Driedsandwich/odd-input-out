import { createBrowserController, examples, maxCases, maxSeed } from "./browser-controller.ts";
import type { AppState } from "./browser-controller.ts";
import { argumentChangesText, callText, outcomeText, reducedInputCountText, snapshotText } from "../core/format.ts";
import type { RunResult, Snapshot } from "../core/types.ts";

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error("Missing page element " + id);
  return found as T;
}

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
for (const { id, label } of examples) {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.addEventListener("click", () => actions.loadExample(id));
  item.append(button);
  element("examples").append(item);
}

const status = element("run-status");
const guesses = element("guessed-parameters");
const finding = element("finding");
const selector = element<HTMLSelectElement>("selected-finding");
const vitest = element<HTMLTextAreaElement>("vitest");
const exportStatus = element("export-status");
const trialSection = element("trial-section");
const trialList = element("trials");
type Result = Extract<AppState, { status: "result" }>;
let displayedFindings: Result["findings"] | undefined;
let displayedSelection: Result["findings"][number] | undefined;
let displayedTrials: AppState["trials"] = [];
let renderedCount = 0;
let trialFrame: number | undefined;

selector.addEventListener("change", () => actions.selectFinding(Number(selector.value)));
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

function renderObservation(side: "before" | "after", result: RunResult, input: Snapshot) {
  element(side + "-outcome").textContent = outcomeText(result);
  element(side + "-arguments").textContent = result.status === "completed"
    ? argumentChangesText(input, result).join("\n") || "No argument changes." : "Unavailable";
}

function renderFinding(state: AppState) {
  const result = state.status === "result" ? state : undefined;
  finding.hidden = !result;
  if (displayedFindings !== result?.findings) {
    displayedFindings = result?.findings;
    selector.replaceChildren(...(displayedFindings ?? []).map((item, index) =>
      new Option(`${index + 1}. ${item.category.replaceAll("-", " ")} (${reducedInputCountText(item.reducedInputCount)})`, String(index))));
  }

  const selected = result?.findings[result.selectedFinding];
  if (displayedSelection === selected) return;
  displayedSelection = selected;
  exportStatus.textContent = "";
  if (!result || !selected) return;

  selector.value = String(result.selectedFinding);
  element("reduced-input").textContent = callText(result.functionName, selected.reducedInput);
  element("local-minimality").textContent = selected.locallyMinimal ? "Locally minimal." : "Local minimality unconfirmed.";
  renderObservation("before", selected.before, selected.reducedInput);
  renderObservation("after", selected.after, selected.reducedInput);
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
    const invalid = state.status === "unsupported-input" && state.field === key;
    if (invalid) {
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", "run-status");
    } else {
      field.removeAttribute("aria-invalid");
      field.removeAttribute("aria-describedby");
    }
  }
  cancel.disabled = state.status !== "working";
  const message = runMessage(state);
  if (status.textContent !== message) status.textContent = message;
  const types = "guessedParameters" in state ? state.guessedParameters : [];
  guesses.hidden = types.length === 0;
  guesses.textContent = types.length ? "Guessed parameter types — " + types.join(", ") : "";
  renderFinding(state);
  renderTrials(state);
});

const first = examples[0];
if (first) actions.loadExample(first.id);
