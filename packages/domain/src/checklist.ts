const checklistLinePattern = /^(\s*[-*+]\s+\[)([ xX])(\]\s*)(.*)$/;

export interface ChecklistItem {
  index: number;
  lineIndex: number;
  checked: boolean;
  text: string;
}

export function checklistItems(bodyMd: string): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const lines = bodyMd.split("\n");

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (line === undefined) continue;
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
