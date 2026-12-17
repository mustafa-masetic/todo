import { useState, type FormEvent, type ReactNode } from "react";

export function ConfirmDeleteDialog({
  kind,
  title,
  text,
  items = [],
  typeKey,
  buttonLabel,
  onConfirm,
  onClose
}: {
  kind: string;
  title: string;
  text: string;
  items?: ReactNode[];
  typeKey?: string;
  buttonLabel: string;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const needsTyping = Boolean(typeKey);
  const confirmed = !needsTyping || typed === typeKey;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!confirmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The delete failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal-backdrop" data-test-id="delete-dialog">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="delete-title">
        <form className="modal-form" onSubmit={submit}>
          <div>
            <div className="kicker">// delete {kind}</div>
            <h2 id="delete-title">{title}</h2>
          </div>
          <p style={{ margin: 0 }}>{text}</p>
          {items.length > 0 ? (
            <ul className="dlist">
              {items.map((item, index) => (
                <li key={index}>{item}</li>
              ))}
            </ul>
          ) : null}
          {typeKey ? (
            <label className="field">
              <span>
                Type <span className="mono">{typeKey}</span> to confirm
              </span>
              <input
                className="input mono"
                data-test-id="delete-confirm-input"
                value={typed}
                onChange={(event) => setTyped(event.target.value)}
                autoComplete="off"
                autoFocus
              />
            </label>
          ) : null}
          <p className="hint" style={{ margin: 0 }}>
            This cannot be undone. The change log keeps one line saying who deleted what and when.
          </p>
          {error ? <p className="form-error">{error}</p> : null}
          <div className="bar">
            <button className="btn" type="button" data-test-id="delete-cancel" onClick={onClose}>
              Cancel
            </button>
            <button className="btn dangerfill" type="submit" data-test-id="delete-confirm-submit" disabled={!confirmed || busy}>
              {buttonLabel}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
