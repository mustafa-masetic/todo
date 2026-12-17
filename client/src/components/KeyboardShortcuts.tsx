import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName.toLowerCase();
  return tag === "input" || tag === "textarea" || tag === "select" || target.isContentEditable;
}

function projectKeyFromPath(pathname: string): string | null {
  const projectMatch = /^\/projects\/([A-Z]{2,5})(?:\/|$)/.exec(pathname);
  if (projectMatch) return projectMatch[1] ?? null;
  const issueMatch = /^\/issues\/([A-Z]{2,5})-\d+(?:\/|$)/.exec(pathname);
  return issueMatch?.[1] ?? null;
}

const shortcuts = [
  ["c", "New issue in the current project"],
  ["/", "Search"],
  ["g p", "Go to projects"],
  ["g l", "Go to the project list"],
  ["g b", "Go to the project board"],
  ["e", "Edit on the issue detail"],
  ["?", "Show this shortcut overview"]
] as const;

export function KeyboardShortcuts() {
  const navigate = useNavigate();
  const location = useLocation();
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    let pendingGo = false;
    let goTimer = 0;

    function focusQuickAdd() {
      window.setTimeout(() => {
        const input = document.querySelector<HTMLElement>('[data-test-id="quick-add-title"]');
        input?.focus();
      }, 80);
    }

    function focusSearch() {
      window.setTimeout(() => {
        const input =
          document.querySelector<HTMLElement>('[data-test-id="global-search-input"]') ??
          document.querySelector<HTMLElement>('[data-test-id="list-search"]');
        input?.focus();
      }, 100);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (isTypingTarget(event.target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      const projectKey = projectKeyFromPath(location.pathname);

      if (pendingGo) {
        window.clearTimeout(goTimer);
        pendingGo = false;
        if (key === "p") {
          event.preventDefault();
          navigate("/");
          return;
        }
        if (key === "l" && projectKey) {
          event.preventDefault();
          navigate(`/projects/${projectKey}`);
          return;
        }
        if (key === "b" && projectKey) {
          event.preventDefault();
          navigate(`/projects/${projectKey}/board`);
          return;
        }
      }

      if (key === "g") {
        pendingGo = true;
        goTimer = window.setTimeout(() => {
          pendingGo = false;
        }, 900);
        return;
      }
      if (key === "?") {
        event.preventDefault();
        setHelpOpen((open) => !open);
        return;
      }
      if (key === "/") {
        event.preventDefault();
        if (!location.pathname.startsWith("/search")) navigate("/search");
        focusSearch();
        return;
      }
      if (key === "c" && projectKey) {
        event.preventDefault();
        if (location.pathname !== `/projects/${projectKey}`) navigate(`/projects/${projectKey}`);
        focusQuickAdd();
        return;
      }
      if (key === "e" && location.pathname.startsWith("/issues/")) {
        const button = document.querySelector<HTMLElement>('[data-test-id="edit-issue"]');
        if (button) {
          event.preventDefault();
          button.click();
        }
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(goTimer);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [location.pathname, navigate]);

  if (!helpOpen) return null;

  return (
    <div className="modal-backdrop" data-test-id="shortcut-help" onClick={() => setHelpOpen(false)}>
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="shortcut-title" onClick={(event) => event.stopPropagation()}>
        <div className="modal-form">
          <div>
            <div className="kicker">// keyboard</div>
            <h2 id="shortcut-title">Shortcuts</h2>
          </div>
          <table className="shortcut-table">
            <tbody>
              {shortcuts.map(([keys, description]) => (
                <tr key={keys}>
                  <td style={{ width: 90 }}>
                    {keys.split(" ").map((part) => (
                      <kbd key={part}>{part}</kbd>
                    ))}
                  </td>
                  <td>{description}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="hint" style={{ margin: 0 }}>Shortcuts never trigger while typing in a field.</p>
          <div className="bar">
            <button className="btn primary" type="button" data-test-id="close-shortcut-help" onClick={() => setHelpOpen(false)}>
              Close
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
