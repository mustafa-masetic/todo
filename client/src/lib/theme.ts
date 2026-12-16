import { useEffect } from "react";
import type { SessionUser } from "../api";

export function useApplyTheme(user: SessionUser | null | undefined) {
  const choice = user?.theme ?? "system";

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const resolved = choice === "system" ? (media.matches ? "dark" : "light") : choice;
      document.documentElement.dataset.theme = resolved;
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [choice]);
}
