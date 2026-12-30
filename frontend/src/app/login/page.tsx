import Link from "next/link";
import { redirect } from "next/navigation";
import { CredentialsSignin } from "next-auth";
import { signIn } from "@/auth";
import AuthPasswordInput from "@/components/AuthPasswordInput";

const ERROR_MESSAGES: Record<string, string> = {
  invalid: "Invalid email or password.",
  locked: "Too many attempts. Try again in 15 minutes.",
  database: "Could not sign you in. Check that MongoDB is running and try again.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; created?: string }>;
}) {
  const { error, created } = await searchParams;
  const errorMessage = error ? ERROR_MESSAGES[error] : undefined;

  return (
    <main className="auth-page">
      <section className="auth-card">
        <p className="eyebrow">OmniSight</p>
        <h1 className="auth-heading">Sign in</h1>
        {created === "1" && (
          <p className="auth-success" role="status">
            Account created. Sign in below.
          </p>
        )}
        {errorMessage && (
          <p className="auth-error" role="alert">
            {errorMessage}
          </p>
        )}

        <form
          className="auth-form"
          action={async (formData: FormData) => {
            "use server";
            const email = String(formData.get("email") ?? "").trim();
            const password = String(formData.get("password") ?? "");
            try {
              await signIn("credentials", {
                email,
                password,
                redirect: false,
              });
            } catch (reason: unknown) {
              if (reason instanceof CredentialsSignin) {
                redirect(
                  reason.code === "locked"
                    ? "/login?error=locked"
                    : "/login?error=invalid",
                );
              }
              redirect("/login?error=database");
            }
            redirect("/");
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
          <button className="auth-submit" type="submit">
            Sign in
          </button>
        </form>

        <div className="auth-divider">
          <span>or</span>
        </div>

        <form
          action={async () => {
            "use server";
            await signIn("google", { redirectTo: "/" });
          }}
        >
          <button className="auth-google" type="submit">
            Continue with Google
          </button>
        </form>

        <p className="auth-footer">
          <Link href="/signup">New here? Create an account</Link>
        </p>
      </section>
    </main>
  );
}
