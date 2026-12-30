import Link from "next/link";
import { redirect } from "next/navigation";
import { AuthError, CredentialsSignin } from "next-auth";
import { signIn } from "@/auth";
import AuthBrand from "@/components/AuthBrand";
import AuthForms from "@/components/AuthForms";
import { localAuthPath } from "@/lib/auth-navigation";
import { normalizeEmail } from "@/lib/users";
import AuthPasswordInput from "@/components/AuthPasswordInput";

const ERROR_MESSAGES: Record<string, string> = {
  invalid: "Invalid email or password.",
  locked: "Too many attempts. Try again in 15 minutes.",
  database: "Could not sign you in. Try again.",
  unavailable: "Sign-in is temporarily unavailable. Please try again in a moment.",
  AccessDenied: "Could not sign you in with this account.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; created?: string; next?: string; callbackUrl?: string }>;
}) {
  const { error, created, next, callbackUrl } = await searchParams;
  const destination = localAuthPath(next ?? callbackUrl);
  const errorMessage = error && typeof error === "string"
    ? (Object.hasOwn(ERROR_MESSAGES, error) ? ERROR_MESSAGES[error] : ERROR_MESSAGES.database)
    : undefined;
  const signupHref = destination === "/" ? "/signup" : `/signup?${new URLSearchParams({ next: destination })}`;

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <AuthBrand />
        <h1 className="auth-heading" id="auth-title">Sign in</h1>
        {created === "1" ? (
          <p className="auth-success" role="status">
            Account created. Sign in below.
          </p>
        ) : (
          <p className="auth-note">Access your parking dashboard.</p>
        )}
        <AuthForms
          initialError={errorMessage}
          label="Sign in"
          action={async (formData) => {
            "use server";
            const email = normalizeEmail(String(formData.get("email") ?? ""));
            const password = String(formData.get("password") ?? "");
            try {
              const result = await signIn("credentials", { email, password, redirectTo: destination, redirect: false });
              if (result === "/login?error=unavailable") return ERROR_MESSAGES.unavailable;
              if (result !== destination) return ERROR_MESSAGES.database;
            } catch (reason: unknown) {
              if (reason instanceof CredentialsSignin) {
                return ERROR_MESSAGES[reason.code === "locked" ? "locked" : "invalid"];
              }
              if (reason instanceof AuthError) return ERROR_MESSAGES.unavailable;
              return ERROR_MESSAGES.database;
            }
            redirect(destination);
          }}
          googleAction={async () => {
            "use server";
            const url = await signIn("google", { redirect: false, redirectTo: destination })
              .catch(() => null);
            if (!url) return ERROR_MESSAGES.database;
            redirect(url);
          }}
        >
          <div className="auth-field">
            <label className="auth-label" htmlFor="login-email">
              Email
            </label>
            <input
              className="auth-input"
              id="login-email"
              name="email"
              type="email"
              autoComplete="email"
              maxLength={254}
              autoCapitalize="none"
              placeholder="you@example.com"
              required
            />
          </div>
          <div className="auth-field">
            <label className="auth-label" htmlFor="password">
              Password
            </label>
            <AuthPasswordInput
              name="password"
              autoComplete="current-password"
              placeholder="Your password"
            />
          </div>
        </AuthForms>

        <p className="auth-footer">
          New to OmniSight? <Link href={signupHref}>Sign up</Link>
        </p>
      </section>
    </main>
  );
}
