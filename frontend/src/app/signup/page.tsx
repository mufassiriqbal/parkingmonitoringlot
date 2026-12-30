import Link from "next/link";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import AuthPasswordInput from "@/components/AuthPasswordInput";
import { createUser, validatePassword } from "@/lib/users";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const ERROR_MESSAGES: Record<string, string> = {
  name: "Name must be 2 to 80 characters.",
  email: "Enter a valid email address.",
  password: "Password must be 10 to 128 characters and not a common password.",
  mismatch: "Passwords do not match.",
  consent: "You must agree to continue.",
  exists: "Could not create the account. Try signing in.",
  generic: "Could not create the account. Try again later.",
  database: "Could not sign you in. Check that MongoDB is running and try again.",
};

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error } = await searchParams;
  const errorMessage = error ? ERROR_MESSAGES[error] : undefined;

  return (
    <main className="auth-page">
      <section className="auth-card">
        <p className="eyebrow">OmniSight</p>
        <h1 className="auth-heading">Create account</h1>
        {errorMessage && (
          <p className="auth-error" role="alert">
            {errorMessage}
          </p>
        )}
        <p className="auth-note">
          Create an account with your email and password, or continue with Google.
        </p>

        <form
          className="auth-form"
          action={async (formData: FormData) => {
            "use server";
            const name = String(formData.get("name") ?? "").trim();
            const email = String(formData.get("email") ?? "").trim();
            const password = String(formData.get("password") ?? "");
            const confirmPassword = String(formData.get("confirmPassword") ?? "");
            const phone = String(formData.get("phone") ?? "").trim();
            const consent = formData.get("consent") === "on";

            if (name.length < 2 || name.length > 80) redirect("/signup?error=name");
            if (!EMAIL_PATTERN.test(email) || email.length > 254) {
              redirect("/signup?error=email");
            }
            if (validatePassword(password) !== null) redirect("/signup?error=password");
            if (password !== confirmPassword) redirect("/signup?error=mismatch");
            if (!consent) redirect("/signup?error=consent");
            if (phone.length > 30) redirect("/signup?error=generic");

            const result = await createUser({ name, email, password, phone });
            if (!result.ok) {
              redirect(
                result.error === "Could not create the account. Try signing in."
                  ? "/signup?error=exists"
                  : "/signup?error=generic",
              );
            }
            redirect("/login?created=1");
          }}
        >
          <div className="auth-field">
            <label className="auth-label" htmlFor="signup-name">
              Name
            </label>
            <input
              className="auth-input"
              id="signup-name"
              name="name"
              type="text"
              autoComplete="name"
              placeholder="Your name"
              required
            />
          </div>
          <div className="auth-field">
            <label className="auth-label" htmlFor="signup-email">
              Email
            </label>
            <input
              className="auth-input"
              id="signup-email"
              name="email"
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              placeholder="you@example.com"
              required
            />
          </div>
          <div className="auth-field">
            <label className="auth-label" htmlFor="signup-phone">
              Phone (optional)
            </label>
            <input
              className="auth-input"
              id="signup-phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="Optional"
            />
          </div>
          <div className="auth-field">
            <label className="auth-label" htmlFor="password">
              Password
            </label>
            <AuthPasswordInput
              name="password"
              autoComplete="new-password"
              placeholder="At least 10 characters"
            />
          </div>
          <div className="auth-field">
            <label className="auth-label" htmlFor="confirmPassword">
              Confirm password
            </label>
            <AuthPasswordInput
              name="confirmPassword"
              autoComplete="new-password"
              placeholder="Repeat password"
            />
          </div>
          <label className="auth-consent">
            <input name="consent" type="checkbox" required />
            <span>I agree</span>
          </label>
          <button className="auth-submit" type="submit">
            Create account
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
          <Link href="/login">Already have an account? Sign in</Link>
        </p>
      </section>
    </main>
  );
}
