const checklistLinePattern = /^((?:\s*>\s*)*\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\]\s*)(.*)$/;
const fenceLinePattern = /^\s{0,3}(`{3,}|~{3,})/;

function fenceCharacter(line: string): "`" | "~" | null {
  const marker = fenceLinePattern.exec(line)?.[1]?.[0];
  return marker === "`" || marker === "~" ? marker : null;
}

export interface ChecklistItem {
  index: number;
  lineIndex: number;
  checked: boolean;
  text: string;
}

export function checklistItems(bodyMd: string): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const lines = bodyMd.split("\n");

  let openFence: "`" | "~" | null = null;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (line === undefined) continue;
    const fence = fenceCharacter(line);
    if (openFence) {
      if (fence === openFence) openFence = null;
      continue;
    }
    if (fence) {
      openFence = fence;
      continue;
    }

    const match = checklistLinePattern.exec(line);
    if (!match) continue;

    items.push({
      index: items.length,
      lineIndex,
      checked: match[2]?.toLowerCase() === "x",
      text: (match[4] ?? "").trim()
    });
  }

  return items;
}

export function countChecklist(bodyMd: string): { checked: number; total: number } {
  const items = checklistItems(bodyMd);
  return {
    checked: items.filter((item) => item.checked).length,
    total: items.length
  };
}

export function toggleChecklistItem(
  bodyMd: string,
  itemIndex: number
): { bodyMd: string; checked: boolean; text: string } | null {
  const lines = bodyMd.split("\n");
  const items = checklistItems(bodyMd);
  const item = items[itemIndex];
  if (!item) return null;

  const line = lines[item.lineIndex];
  if (line === undefined) return null;
  const match = checklistLinePattern.exec(line);
  if (!match) return null;

  const checked = !item.checked;
  lines[item.lineIndex] = `${match[1] ?? ""}${checked ? "x" : " "}${match[3] ?? "] "}${match[4] ?? ""}`;

  return {
    bodyMd: lines.join("\n"),
    checked,
    text: item.text
  };
}
