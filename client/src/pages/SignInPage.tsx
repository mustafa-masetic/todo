import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { signIn } from "../api";
import { Logo } from "../components/Logo";
import { useMe } from "../lib/session";

export function SignInPage() {
  const me = useMe();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const signInMutation = useMutation({
    mutationFn: () => signIn(email, password),
    onSuccess: (user) => {
      queryClient.setQueryData(["me"], user);
      const state = location.state as { from?: string } | null;
      navigate(state?.from && state.from !== "/signin" ? state.from : "/", { replace: true });
    }
  });

  if (me.data) return <Navigate to="/" replace />;

  function submit(event: FormEvent) {
    event.preventDefault();
    signInMutation.mutate();
  }

  return (
    <main className="center-screen">
      <section className="signin-card" data-test-id="signin-page">
        <div className="signin-logo">
          <Logo />
        </div>
        <div>
          <span className="kicker">// sign in</span>
          <h1>Work that waits for you</h1>
        </div>
        <form onSubmit={submit} className="form-stack">
          <label className="field">
            <span>Email</span>
            <input
              data-test-id="signin-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              required
            />
          </label>
          <label className="field">
            <span>Password</span>
            <input
              data-test-id="signin-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              required
            />
          </label>
          {signInMutation.error ? (
            <p className="form-error" data-test-id="signin-error">
              {signInMutation.error.message}
            </p>
          ) : null}
          <button className="button button-primary" data-test-id="signin-submit" type="submit" disabled={signInMutation.isPending}>
            {signInMutation.isPending ? "Signing in…" : "Sign in"}
          </button>
        </form>
        <p className="signin-note">Accounts are created by the owner. There is no public registration.</p>
      </section>
    </main>
  );
}
