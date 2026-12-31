"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";

type AuthFormsProps = {
  action: (formData: FormData) => Promise<string | void>;
  googleAction: () => Promise<string | void>;
  initialError?: string;
  label: string;
  children: ReactNode;
};

export default function AuthForms({ action, googleAction, initialError, label, children }: AuthFormsProps) {
  const [error, setError] = useState(initialError);
  const [pending, setPending] = useState<"form" | "google" | null>(null);
  const submitting = useRef(false);

  async function submit(event: FormEvent<HTMLFormElement>, kind: "form" | "google") {
    event.preventDefault();
    if (submitting.current) return;
    const data = new FormData(event.currentTarget);
    submitting.current = true;
    setPending(kind);
    setError(undefined);
    try {
      const message = await (kind === "form" ? action(data) : googleAction());
      if (typeof message === "string") setError(message);
    } catch {
      setError("Could not complete the request. Try again.");
    } finally {
      submitting.current = false;
      setPending(null);
    }
  }

  return (
    <>
      {error && <p className="auth-error" role="alert">{error}</p>}
      <form
        className="auth-form"
        aria-busy={pending === "form"}
        onChange={() => setError(undefined)}
        onSubmit={(event) => void submit(event, "form")}
      >
        {children}
        <button className="auth-submit" type="submit" disabled={pending !== null}>
          {pending === "form" ? "Please wait…" : label}
        </button>
      </form>
      <div className="auth-divider"><span>or</span></div>
      <form aria-busy={pending === "google"} onSubmit={(event) => void submit(event, "google")}>
        <button className="auth-google" type="submit" disabled={pending !== null}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.76h3.57c2.09-1.92 3.27-4.75 3.27-8.09Z" />
            <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.76c-.98.66-2.23 1.06-3.71 1.06a6.6 6.6 0 0 1-6.17-4.56H2.15v2.84A11 11 0 0 0 12 23Z" />
            <path fill="#FBBC05" d="M5.83 14.08a6.6 6.6 0 0 1 0-4.16V7.08H2.15a11 11 0 0 0 0 9.84Z" />
            <path fill="#EA4335" d="M12 5.36c1.62 0 3.06.56 4.2 1.64l3.15-3.15A10.55 10.55 0 0 0 12 1a11 11 0 0 0-9.85 6.08l3.68 2.84A6.6 6.6 0 0 1 12 5.36Z" />
          </svg>
          {pending === "google" ? "Connecting…" : "Continue with Google"}
        </button>
      </form>
    </>
  );
}
