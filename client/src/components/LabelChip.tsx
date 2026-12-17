import type { Label } from "@veritygate/domain";

export function LabelChip({ label }: { label: Label }) {
  return (
    <span className={`label-chip label-${label.color}`} data-test-id={`label-${label.id}`}>
      {label.name}
    </span>
  );
}
