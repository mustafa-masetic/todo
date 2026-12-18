import { useCallback, useEffect, useState } from "react";

export interface BoardPrefs {
  hidden: string[];
  doneByRecency: boolean;
}

const defaults: BoardPrefs = { hidden: [], doneByRecency: false };

function read(storageKey: string): BoardPrefs {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(storageKey) ?? "null") as Partial<BoardPrefs> | null;
    return {
      hidden: Array.isArray(parsed?.hidden) ? parsed.hidden.filter((id): id is string => typeof id === "string") : [],
      doneByRecency: parsed?.doneByRecency === true
    };
  } catch {
    return defaults;
  }
}

export function useBoardPrefs(userId: string | undefined, projectKey: string) {
  const storageKey = `vg:board:${userId ?? "anonymous"}:${projectKey}`;
  const [loaded, setLoaded] = useState(() => ({ storageKey, prefs: read(storageKey) }));

  useEffect(() => {
    setLoaded((current) => (current.storageKey === storageKey ? current : { storageKey, prefs: read(storageKey) }));
  }, [storageKey]);

  const update = useCallback(
    (change: (prefs: BoardPrefs) => BoardPrefs) => {
      setLoaded((current) => {
        const base = current.storageKey === storageKey ? current.prefs : read(storageKey);
        const prefs = change(base);
        try {
          window.localStorage.setItem(storageKey, JSON.stringify(prefs));
        } catch {
          // View preferences are best effort; a full or blocked storage must not break the board.
        }
        return { storageKey, prefs };
      });
    },
    [storageKey]
  );

  return {
    prefs: loaded.storageKey === storageKey ? loaded.prefs : read(storageKey),
    hideColumn: (stateId: string) => update((prefs) => ({ ...prefs, hidden: [...new Set([...prefs.hidden, stateId])] })),
    showColumn: (stateId: string) => update((prefs) => ({ ...prefs, hidden: prefs.hidden.filter((id) => id !== stateId) })),
    toggleDoneRecency: () => update((prefs) => ({ ...prefs, doneByRecency: !prefs.doneByRecency }))
  };
}
