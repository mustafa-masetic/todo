import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ThemeChoice } from "@veritygate/domain";
import { Link, Outlet, useNavigate } from "react-router-dom";
import { signOut, type SessionUser } from "../api";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { Logo } from "./Logo";

export function AppLayout({ user }: { user: SessionUser }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const signOutMutation = useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      queryClient.setQueryData(["me"], null);
      await queryClient.invalidateQueries();
      navigate("/signin", { replace: true });
    }
  });
  const themeCommand = useDomainCommand();

  function saveTheme(theme: ThemeChoice) {
    themeCommand.mutate({
      command: makeCommand("user.setTheme", { theme }),
      state: domainStateFrom({ user }),
      user
    });
  }

  return (
    <>
      <header className="top-nav">
        <div className="nav-inner">
          <Link to="/" className="logo-link" aria-label="VerityGate tasks home">
            <Logo />
          </Link>
          <div className="nav-actions">
            <label className="theme-control">
              <span className="kicker">// theme</span>
              <select
                data-test-id="theme-select"
                value={user.theme}
                onChange={(event) => saveTheme(event.target.value as ThemeChoice)}
                aria-label="Theme"
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            <span className="user-chip" data-test-id="signed-in-user">
              {user.name}
            </span>
            <button className="button button-secondary" type="button" data-test-id="sign-out" onClick={() => signOutMutation.mutate()}>
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="page-shell">
        <Outlet />
      </main>
    </>
  );
}
