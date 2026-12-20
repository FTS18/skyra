import { LogIn } from "lucide-react";
import { useState } from "react";
import {
  isFirebaseAuthConfigured,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail
} from "../../lib/firebaseAuth.ts";

export interface SignInPanelProps {
  readonly compact?: boolean;
  readonly onSignedIn?: () => void;
}

export function SignInPanel({ compact = false, onSignedIn }: SignInPanelProps) {
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  if (!isFirebaseAuthConfigured()) {
    return (
      <p className="rounded-lg bg-(--skyra-bg-canvas)/60 p-2.5 text-[11px] text-(--skyra-text-muted)">
        Firebase Auth environment variables are not configured on this build.
      </p>
    );
  }

  const handleGoogle = async () => {
    setBusy(true);
    setErrorMsg(null);
    try {
      await signInWithGoogle();
      onSignedIn?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Google sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.SyntheticEvent) => {
    e.preventDefault();
    if (!email.trim() || password.length < 6) {
      setErrorMsg("Enter a valid email and a password of at least 6 characters.");
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      if (mode === "signup") {
        await signUpWithEmail(email, password, name);
      } else {
        await signInWithEmail(email, password);
      }
      onSignedIn?.();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={`flex flex-col gap-2 rounded-xl bg-(--skyra-bg-canvas)/55 ${compact ? "p-2.5" : "p-3.5"}`}>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void handleGoogle();
        }}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-(--skyra-accent)/20 px-3 py-1.5 text-xs font-medium text-(--skyra-accent) transition-colors hover:bg-(--skyra-accent)/30 disabled:opacity-50"
      >
        <LogIn size={13} aria-hidden="true" />
        Continue with Google
      </button>

      <div className="flex items-center gap-2 text-[10px] text-(--skyra-text-muted)">
        <span className="h-px flex-1 bg-(--skyra-border)" />
        <span>or email</span>
        <span className="h-px flex-1 bg-(--skyra-border)" />
      </div>

      <form
        className="flex flex-col gap-1.5"
        onSubmit={(e) => {
          void handleEmailSubmit(e);
        }}
      >
        {mode === "signup" && (
          <input
            type="text"
            maxLength={48}
            placeholder="Display name (optional)"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
            className="rounded-lg border border-(--skyra-border) bg-(--skyra-bg-surface)/70 px-2.5 py-1.5 text-[11px] text-(--skyra-text-primary)"
          />
        )}
        <input
          type="email"
          required
          autoComplete="email"
          placeholder="Email address"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
          }}
          className="rounded-lg border border-(--skyra-border) bg-(--skyra-bg-surface)/70 px-2.5 py-1.5 text-[11px] text-(--skyra-text-primary)"
        />
        <input
          type="password"
          required
          minLength={6}
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          placeholder="Password (min 6 chars)"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
          }}
          className="rounded-lg border border-(--skyra-border) bg-(--skyra-bg-surface)/70 px-2.5 py-1.5 text-[11px] text-(--skyra-text-primary)"
        />
        {errorMsg && <p className="text-[10.5px] text-(--skyra-danger-text)">{errorMsg}</p>}
        <div className="flex items-center justify-between gap-2 pt-0.5">
          <button
            type="button"
            onClick={() => {
              setMode((m) => (m === "signin" ? "signup" : "signin"));
              setErrorMsg(null);
            }}
            className="text-[10.5px] text-(--skyra-text-muted) hover:text-(--skyra-text-primary)"
          >
            {mode === "signin" ? "Create account" : "Have an account? Sign in"}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-(--skyra-surface-hover)/60 px-3 py-1 text-[11px] font-medium text-(--skyra-text-primary) hover:bg-(--skyra-surface-hover) disabled:opacity-50"
          >
            {busy ? "Please wait..." : mode === "signin" ? "Sign In" : "Create Account"}
          </button>
        </div>
      </form>
    </div>
  );
}
