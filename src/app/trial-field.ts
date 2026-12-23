import { argumentChangesText, callText, outcomeText, snapshotText } from "../core/format.ts";
import type { RunResult, Snapshot } from "../core/types.ts";
import type { AppState, TriedInput } from "./types.ts";

const revealTime = 1_000;
const ringRadius = 7;
const maxRows = 96;
const number = new Intl.NumberFormat("en");

export const trialLabels = {
  same: "Same result",
  different: "Different result",
  inconclusive: "Inconclusive",
} as const;

interface FieldElements {
  section: HTMLElement;
  layout: HTMLElement;
  canvas: HTMLCanvasElement;
  finding: HTMLElement;
  reducedCaption: HTMLElement;
  line: SVGPathElement;
  note: HTMLElement;
  preview: HTMLElement;
  previewLabel: HTMLElement;
  previewInput: HTMLElement;
  previewBefore: HTMLElement;
  previewAfter: HTMLElement;
  announcement: HTMLElement;
  marks: Record<TriedInput["result"], HTMLElement>;
}

function observation(input: Snapshot, result: RunResult) {
  return [outcomeText(result), ...argumentChangesText(input, result)].join("\n");
}

export function createTrialField(elements: FieldElements, selectFinding: (index: number) => void) {
  const { canvas, section, finding, reducedCaption, layout, line, note, preview, previewLabel, previewInput,
    previewBefore, previewAfter, announcement, marks } = elements;
  const context = canvas.getContext("2d");
  const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const stacked = matchMedia("(max-width: 760px)");
  const forcedColors = matchMedia("(forced-colors: active)");
  let trials: readonly TriedInput[] = [];
  let selectedFinding: number | undefined;
  let representative = -1;
  let pinned = -1;
  let active = -1;
  let hover = -1;
  let previewed: TriedInput | undefined;
  let name = "";
  let expected = 0;
  let visible = 0;
  let start = 0;
  let frame: number | undefined;
  let width = 0;
  let height = 0;
  let columns = 1;
  let dx = 1;
  let dy = 1;

  function point(index: number) {
    return { x: (index % columns + .5) * dx, y: (Math.floor(index / columns) + .5) * dy };
  }

  function anchorIndex() {
    return pinned >= 0 ? pinned : representative;
  }

  function labelRepresentative() {
    reducedCaption.hidden = pinned < 0 || pinned === representative;
  }

  function showPreview(announce = false) {
    const index = hover >= 0 ? hover : active;
    const trial = index < visible ? trials[index] : undefined;
    preview.hidden = !trial;
    if (trial && (previewed !== trial || announce)) {
      previewLabel.textContent = `Trial ${number.format(index + 1)} · ${trialLabels[trial.result]}`;
      previewInput.textContent = name ? callText(name, trial.input) : snapshotText(trial.input);
      previewBefore.textContent = observation(trial.input, trial.before);
      previewAfter.textContent = observation(trial.input, trial.after);
      if (trial.reason) previewLabel.textContent += ". " + trial.reason;
      if (announce) {
        announcement.textContent = [previewLabel.textContent, previewInput.textContent,
          "Before: " + previewBefore.textContent, "After: " + previewAfter.textContent].join(". ");
      }
    }
    previewed = trial;
  }

  function connect() {
    const anchor = anchorIndex();
    if (anchor < 0 || anchor >= visible || finding.hidden) {
      line.removeAttribute("d");
      return;
    }
    // Measure in layout pixels, so the line stays on its dot when an ancestor is scaled.
    const outer = layout.getBoundingClientRect();
    const scale = outer.width / layout.offsetWidth || 1;
    const within = (node: Element) => {
      const { left, right, top, bottom } = node.getBoundingClientRect();
      return { left: (left - outer.left) / scale, right: (right - outer.left) / scale,
        top: (top - outer.top) / scale, bottom: (bottom - outer.top) / scale };
    };
    const from = within(canvas);
    const to = within(finding);
    const dot = point(anchor);
    const y = from.top + canvas.clientTop + dot.y;
    const x = from.left + dot.x;
    const direction = dot.y + dy / 2 >= height - 1 ? -1 : 1;
    const lane = y + direction * dy / 2;
    const lead = y + direction * ringRadius;
    const rail = from.right;
    const panelX = to.left;
    const panelTop = to.top;
    const panelY = Math.max(panelTop + 16, Math.min(lane, to.bottom - 16));
    const path = stacked.matches
      ? `M ${x} ${lead} V ${lane} H ${rail + 8} V ${panelTop}`
      : panelY === lane
      ? `M ${x} ${lead} V ${lane} H ${panelX}`
      : `M ${x} ${lead} V ${lane} H ${rail + 18} V ${panelY} H ${panelX}`;
    line.setAttribute("d", path);
  }

  function paint(now: number) {
    frame = undefined;
    if (!context || section.hidden) return;
    width = canvas.clientWidth;
    if (!width) return;
    const estimate = Math.max(trials.length, expected);
    const available = width;
    columns = Math.min(Math.max(1, Math.floor(available / 17)), Math.max(1, Math.ceil(Math.sqrt(estimate * (available / 250)))));
    dx = available / columns;
    const capacity = columns * maxRows;
    const count = Math.min(trials.length, capacity);
    const rows = Math.max(1, Math.ceil(Math.min(estimate, capacity) / columns));
    dy = Math.max(17, Math.min(44, (stacked.matches ? 144 : 184) / rows));
    height = Math.round(Math.max(132, rows * dy));
    canvas.style.height = (height + 2) + "px";
    const scale = Math.min(devicePixelRatio || 1, 3);
    const pixelsWide = Math.round(width * scale);
    const pixelsHigh = Math.round(height * scale);
    if (canvas.width !== pixelsWide || canvas.height !== pixelsHigh) {
      canvas.width = pixelsWide;
      canvas.height = pixelsHigh;
    }
    context.setTransform(pixelsWide / width, 0, 0, pixelsHigh / height, 0, 0);
    context.clearRect(0, 0, width, height);
    const fraction = reducedMotion.matches ? 1 : Math.min(1, (now - start) / revealTime);
    visible = Math.min(count, Math.max(1, Math.ceil(Math.max(0, fraction) * Math.min(estimate, capacity))));
    canvas.dataset.visibleTrials = String(visible);
    canvas.dataset.columns = String(columns);
    const colors = {
      same: getComputedStyle(marks.same).color,
      different: getComputedStyle(marks.different).color,
      inconclusive: getComputedStyle(marks.inconclusive).color,
    };
    const anchor = anchorIndex();
    for (let index = 0; index < visible; index++) {
      const trial = trials[index]!;
      const { x, y } = point(index);
      context.fillStyle = colors[trial.result];
      context.strokeStyle = colors[trial.result];
      context.lineWidth = 1.4;
      if (trial.result === "same") {
        context.beginPath();
        context.arc(x, y, 3.8, 0, 2 * Math.PI);
        context.fill();
      } else if (trial.result === "different") {
        context.beginPath();
        context.moveTo(x, y - 5);
        context.lineTo(x + 5, y);
        context.lineTo(x, y + 5);
        context.lineTo(x - 5, y);
        context.closePath();
        context.fill();
        if (index === anchor) {
          context.beginPath();
          context.arc(x, y, ringRadius, 0, 2 * Math.PI);
          context.stroke();
        }
      } else {
        context.strokeRect(x - 3.5, y - 3.5, 7, 7);
      }
      if (index !== anchor && (index === hover || (index === active && document.activeElement === canvas))) {
        context.strokeStyle = getComputedStyle(canvas).color;
        context.strokeRect(x - 8, y - 8, 16, 16);
      }
    }
    note.hidden = count === trials.length;
    if (!note.hidden) note.textContent = `Showing ${number.format(count)} of ${number.format(trials.length)} tried inputs. The list includes all trials.`;
    connect();
    showPreview();
    if (fraction < 1) schedule();
  }

  function schedule() {
    frame ??= requestAnimationFrame(paint);
  }

  function hit(event: PointerEvent | MouseEvent) {
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top - canvas.clientTop;
    const column = Math.floor(x / dx);
    const index = Math.floor(y / dy) * columns + column;
    if (column < 0 || column >= columns || index < 0 || index >= visible) return -1;
    const center = point(index);
    return Math.hypot(x - center.x, y - center.y) <= Math.min(18, Math.max(10, dx / 2)) ? index : -1;
  }

  function activate(index: number) {
    const trial = trials[index];
    if (!trial || index >= visible) return;
    active = index;
    hover = -1;
    if (trial.findingIndex !== null) {
      pinned = index;
      selectFinding(trial.findingIndex);
      labelRepresentative();
    }
    showPreview(true);
    schedule();
  }

  canvas.addEventListener("pointermove", (event) => {
    const next = hit(event);
    if (next === hover) return;
    hover = next;
    showPreview();
    schedule();
  });
  canvas.addEventListener("pointerleave", () => {
    hover = -1;
    showPreview();
    schedule();
  });
  canvas.addEventListener("click", (event) => {
    const index = hit(event);
    if (index < 0) return;
    canvas.focus({ preventScroll: true });
    activate(index);
  });
  canvas.addEventListener("focus", () => {
    if (active === -1) active = Math.max(0, Math.min(visible - 1, anchorIndex()));
    showPreview(true);
    schedule();
  });
  canvas.addEventListener("blur", () => {
    active = -1;
    showPreview();
    schedule();
  });
  canvas.addEventListener("keydown", (event) => {
    if (!visible || event.altKey || event.ctrlKey || event.metaKey) return;
    let next: number;
    switch (event.key) {
      case "ArrowRight": next = active + 1; break;
      case "ArrowLeft": next = active - 1; break;
      case "ArrowDown": next = active + columns; break;
      case "ArrowUp": next = active - columns; break;
      case "Home": next = 0; break;
      case "End": next = visible - 1; break;
      case "Enter":
      case " ":
        event.preventDefault();
        activate(active);
        return;
      default: return;
    }
    event.preventDefault();
    active = Math.max(0, Math.min(visible - 1, next));
    hover = -1;
    showPreview(true);
    schedule();
  });
  const resize = new ResizeObserver(schedule);
  resize.observe(canvas);
  resize.observe(finding);
  resize.observe(layout);
  for (const preference of [reducedMotion, stacked, forcedColors]) preference.addEventListener("change", schedule);

  return (state: AppState) => {
    if (!state.trials.length && trials.length) {
      active = hover = pinned = representative = -1;
      visible = 0;
      announcement.textContent = "";
    }
    if (state.status === "working" && state.progress.phase === "preparing") start = performance.now();
    trials = state.trials;
    name = "functionName" in state ? state.functionName : "";
    expected = state.status === "working" ? state.progress.generatedTotal ?? 0 : trials.length;
    selectedFinding = state.status === "result" ? state.selectedFinding : undefined;
    if (pinned >= 0 && trials[pinned]?.findingIndex !== selectedFinding) pinned = -1;
    representative = -1;
    if (state.status === "result") {
      const input = JSON.stringify(state.findings[state.selectedFinding]?.reducedInput);
      representative = trials.findIndex((trial) => JSON.stringify(trial.input) === input);
    }
    labelRepresentative();
    section.hidden = trials.length === 0;
    if (section.hidden) {
      line.removeAttribute("d");
      showPreview();
    }
    schedule();
  };
}
