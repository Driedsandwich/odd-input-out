// Bound the alignment work for pasted sources. On large edits, mark the whole changed span.
const maxAlignmentCells = 1_000_000;

export function changedLines(before: readonly string[], after: readonly string[]) {
  let start = 0;
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (start < beforeEnd && start < afterEnd && before[start] === after[start]) start++;
  while (beforeEnd > start && afterEnd > start && before[beforeEnd - 1] === after[afterEnd - 1]) {
    beforeEnd--;
    afterEnd--;
  }

  const removed = new Set<number>();
  const added = new Set<number>();
  const rows = beforeEnd - start + 1;
  const columns = afterEnd - start + 1;
  let i = start;
  let j = start;
  if (rows > 1 && columns > 1 && rows * columns <= maxAlignmentCells) {
    const lengths = new Uint32Array(rows * columns);
    for (let row = rows - 2; row >= 0; row--) {
      for (let column = columns - 2; column >= 0; column--) {
        const cell = row * columns + column;
        lengths[cell] = before[start + row] === after[start + column]
          ? 1 + lengths[cell + columns + 1]!
          : Math.max(lengths[cell + columns]!, lengths[cell + 1]!);
      }
    }
    while (i < beforeEnd && j < afterEnd) {
      const cell = (i - start) * columns + j - start;
      if (before[i] === after[j]) {
        i++;
        j++;
      } else if (lengths[cell + columns]! >= lengths[cell + 1]!) {
        removed.add(i++);
      } else {
        added.add(j++);
      }
    }
  }
  for (; i < beforeEnd; i++) removed.add(i);
  for (; j < afterEnd; j++) added.add(j);
  return [removed, added] as const;
}

interface Editor {
  field: HTMLTextAreaElement;
  highlight: HTMLPreElement;
  label: HTMLElement;
}

function syncOverlay({ field, highlight }: Editor) {
  highlight.style.width = `${field.clientWidth}px`;
  highlight.style.height = `${field.clientHeight}px`;
  highlight.scrollTop = field.scrollTop;
  highlight.scrollLeft = field.scrollLeft;
}

function paintLines(editor: Editor, lines: readonly string[], changes: ReadonlySet<number>) {
  const { label, highlight } = editor;
  label.hidden = changes.size === 0;
  label.textContent = changes.size === 0 ? ""
    : `Changed ${changes.size === 1 ? "line" : "lines"} ${[...changes].map((index) => index + 1).join(", ")}`;
  const code = document.createDocumentFragment();
  if (changes.size > 0) {
    for (const [index, line] of lines.entries()) {
      const row = document.createElement("span");
      row.textContent = line || "\u200b";
      row.classList.toggle("changed-line", changes.has(index));
      code.append(row);
    }
  }
  highlight.replaceChildren(code);
  syncOverlay(editor);
}

export function createSourceHighlights(before: Editor, after: Editor) {
  for (const editor of [before, after]) {
    const sync = () => syncOverlay(editor);
    editor.field.addEventListener("scroll", sync);
    new ResizeObserver(sync).observe(editor.field);
  }
  let previousBefore: string | undefined;
  let previousAfter: string | undefined;
  return () => {
    const beforeText = before.field.value;
    const afterText = after.field.value;
    if (beforeText === previousBefore && afterText === previousAfter) return;
    previousBefore = beforeText;
    previousAfter = afterText;
    const beforeLines = beforeText === "" ? [] : beforeText.split("\n");
    const afterLines = afterText === "" ? [] : afterText.split("\n");
    const [removed, added] = changedLines(beforeLines, afterLines);
    paintLines(before, beforeLines, removed);
    paintLines(after, afterLines, added);
  };
}
