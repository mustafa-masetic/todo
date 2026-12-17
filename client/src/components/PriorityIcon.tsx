import type { Priority } from "@veritygate/domain";

export function PriorityIcon({ priority, labeled = false }: { priority: Priority; labeled?: boolean }) {
  const label = priority === "none" ? "No priority" : `Priority ${priority}`;
  const icon = (() => {
    if (priority === "urgent") {
      return (
        <svg className="priority-icon priority-urgent" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M8 2 13 7h-3v7H6V7H3Z" fill="currentColor" />
        </svg>
      );
    }
    if (priority === "high") {
      return (
        <svg className="priority-icon priority-high" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M3 10h2v4H3zM7 6h2v8H7zM11 2h2v12h-2z" fill="currentColor" />
        </svg>
      );
    }
    if (priority === "medium") {
      return (
        <svg className="priority-icon priority-medium" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 10h2v4H4zM10 6h2v8h-2z" fill="currentColor" />
        </svg>
      );
    }
    if (priority === "low") {
      return (
        <svg className="priority-icon priority-low" viewBox="0 0 16 16" aria-hidden="true">
          <path d="M6 10h4v4H6z" fill="currentColor" />
        </svg>
      );
    }
    return (
      <svg className="priority-icon priority-none" viewBox="0 0 16 16" aria-hidden="true">
        <path d="M4 8h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
    );
  })();

  return (
    <span className="priority" title={label} aria-label={label}>
      {icon}
      {labeled ? <span>{priority === "none" ? "None" : priority}</span> : null}
    </span>
  );
}
