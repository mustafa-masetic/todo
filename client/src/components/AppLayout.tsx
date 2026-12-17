import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { canManageGlobal, type ThemeChoice } from "@veritygate/domain";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { changePassword, getProject, signOut, type SessionUser } from "../api";
import { domainStateFrom, makeCommand, useDomainCommand } from "../lib/commands";
import { actorContextFromUser } from "../lib/session";
import { initials, roleLabel } from "../lib/format";
import { ChevronIcon, KeyIcon, ShieldIcon, SignOutIcon, SunIcon } from "./Icons";
import { KeyboardShortcuts } from "./KeyboardShortcuts";
import { Logo } from "./Logo";

function projectKeyFromPath(pathname: string): string | null {
  const projectMatch = /^\/projects\/([A-Z]{2,5})(?:\/|$)/.exec(pathname);
  if (projectMatch) return projectMatch[1] ?? null;
  const issueMatch = /^\/issues\/([A-Z]{2,5})-\d+(?:\/|$)/.exec(pathname);
  return issueMatch?.[1] ?? null;
}

function issueKeyFromPath(pathname: string): string | null {
  return /^\/issues\/([A-Z]{2,5}-\d+)(?:\/|$)/.exec(pathname)?.[1] ?? null;
}

function Breadcrumbs() {
  const location = useLocation();
  const projectKey = projectKeyFromPath(location.pathname);
  const issueKey = issueKeyFromPath(location.pathname);
  const projectQuery = useQuery({
    queryKey: ["project", projectKey],
    queryFn: () => getProject(projectKey as string),
    enabled: Boolean(projectKey),
    staleTime: 30_000
  });
  const projectName = projectQuery.data?.name ?? projectKey;

  if (location.pathname.startsWith("/dashboard")) {
    const section = location.pathname.split("/")[2];
    return (
      <div className="crumbs" data-test-id="breadcrumbs">
        <Link to="/dashboard">Dashboard</Link>
        {section ? (
          <>
            <ChevronIcon />
            <b>{section.charAt(0).toUpperCase() + section.slice(1)}</b>
          </>
        ) : (
          <>
            <ChevronIcon />
            <b>Overview</b>
          </>
        )}
      </div>
    );
  }

  if (!projectKey) {
    return (
      <div className="crumbs" data-test-id="breadcrumbs">
        <b>Projects</b>
      </div>
    );
  }

  return (
    <div className="crumbs" data-test-id="breadcrumbs">
      <Link to="/">Projects</Link>
      <ChevronIcon />
      {issueKey ? (
        <>
          <Link to={`/projects/${projectKey}`}>{projectName}</Link>
          <ChevronIcon />
          <b>{issueKey}</b>
        </>
      ) : (
        <b>{projectName}</b>
      )}
    </div>
  );
}

function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const mutation = useMutation({
    mutationFn: () => changePassword(currentPassword, newPassword, confirmPassword)
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    mutation.mutate();
  }

  return (
    <div className="modal-backdrop" data-test-id="change-password-dialog">
      <section className="modal-card" role="dialog" aria-modal="true" aria-labelledby="password-title">
        <form onSubmit={submit} className="modal-form">
          <div>
            <div className="kicker">// account</div>
            <h2 id="password-title">Change password</h2>
          </div>
          <label className="field">
            <span>Current password</span>
            <input
              className="input"
              data-test-id="current-password-input"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => setCurrentPassword(event.target.value)}
              autoFocus
              required
            />
          </label>
          <label className="field">
            <span>New password</span>
            <input
              className="input"
              data-test-id="new-password-input"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Repeat new password</span>
            <input
              className="input"
              data-test-id="repeat-password-input"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              required
            />
          </label>
          {mutation.error ? <p className="form-error">{mutation.error.message}</p> : null}
          {mutation.isSuccess ? <p className="form-success">Password changed. Other sessions were signed out.</p> : null}
          <p className="hint">Other sessions are signed out after the change.</p>
          <div className="bar">
            <button className="btn" type="button" onClick={onClose}>
              Close
            </button>
            <button className="btn primary" data-test-id="change-password-submit" type="submit" disabled={mutation.isPending}>
              Change password
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}

export function AppLayout({ user }: { user: SessionUser }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [menuOpen, setMenuOpen] = useState(false);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const owner = canManageGlobal(actorContextFromUser(user));

  const signOutMutation = useMutation({
    mutationFn: signOut,
    onSuccess: async () => {
      queryClient.setQueryData(["me"], null);
      await queryClient.invalidateQueries();
      navigate("/signin", { replace: true });
    }
  });
  const themeCommand = useDomainCommand();

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setMenuOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMenuOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  function saveTheme(theme: ThemeChoice) {
    themeCommand.mutate({
      command: makeCommand("user.setTheme", { theme }),
      state: domainStateFrom({ user }),
      user
    });
  }

  const globalRole = user.memberships.find((membership) => membership.scope === "global")?.role;

  return (
    <>
      <header className="nav">
        <Link to="/" className="brand" aria-label="VerityGate Tasks, projects">
          <Logo />
        </Link>
        <Breadcrumbs />
        <span className="sp" />
        {owner ? (
          <Link className="navlink" data-test-id="dashboard-link" to="/dashboard">
            Dashboard
          </Link>
        ) : null}
        <div className="acct" ref={menuRef}>
          <button
            className="avatar"
            type="button"
            data-test-id="account-menu-button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label="Account menu"
            onClick={() => setMenuOpen((open) => !open)}
          >
            {initials(user.name)}
          </button>
          <div className={menuOpen ? "menu card open" : "menu card"} role="menu" data-test-id="account-menu">
            <div className="me" data-test-id="signed-in-user">
              <b>{user.name}</b>
              <span>
                {user.email} · {roleLabel(globalRole)}
              </span>
            </div>
            {owner ? (
              <Link to="/dashboard" role="menuitem" onClick={() => setMenuOpen(false)}>
                <ShieldIcon />
                Dashboard
              </Link>
            ) : null}
            <button
              type="button"
              role="menuitem"
              data-test-id="open-change-password"
              onClick={() => {
                setMenuOpen(false);
                setPasswordOpen(true);
              }}
            >
              <KeyIcon />
              Change password
            </button>
            <label className="mthemes" htmlFor="theme-select">
              <SunIcon />
              Theme
              <select
                className="input"
                id="theme-select"
                data-test-id="theme-select"
                value={user.theme}
                onChange={(event) => saveTheme(event.target.value as ThemeChoice)}
              >
                <option value="system">System</option>
                <option value="light">Light</option>
                <option value="dark">Dark</option>
              </select>
            </label>
            <hr />
            <button type="button" role="menuitem" data-test-id="sign-out" onClick={() => signOutMutation.mutate()}>
              <SignOutIcon />
              Sign out
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <Outlet />
      </main>
      {passwordOpen ? <ChangePasswordDialog onClose={() => setPasswordOpen(false)} /> : null}
      <KeyboardShortcuts />
    </>
  );
}
