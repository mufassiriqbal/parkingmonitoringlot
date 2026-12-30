import Link from "next/link";
import { redirect } from "next/navigation";
import { signIn } from "@/auth";
import AuthBrand from "@/components/AuthBrand";
import AuthForms from "@/components/AuthForms";
import { localAuthPath } from "@/lib/auth-navigation";
import AuthPasswordInput from "@/components/AuthPasswordInput";
import { createUser, isValidEmail, normalizeEmail, validatePassword } from "@/lib/users";

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; callbackUrl?: string }>;
}) {
  const { next, callbackUrl } = await searchParams;
  const destination = localAuthPath(next ?? callbackUrl);
  const loginHref = destination === "/" ? "/login" : `/login?${new URLSearchParams({ next: destination })}`;

  return (
    <main className="auth-page">
      <section className="auth-card" aria-labelledby="auth-title">
        <AuthBrand />
        <h1 className="auth-heading" id="auth-title">Create account</h1>
        <p className="auth-note">
          Monitor parking availability and view reports.
        </p>

        <AuthForms
          label="Create account"
          action={async (formData) => {
            "use server";
            const name = String(formData.get("name") ?? "").trim();
            const email = normalizeEmail(String(formData.get("email") ?? ""));
            const password = String(formData.get("password") ?? "");
            const confirmPassword = String(formData.get("confirmPassword") ?? "");
            const phone = String(formData.get("phone") ?? "").trim();

            if (name.length < 2 || name.length > 80) return "Name must be 2 to 80 characters.";
            if (!isValidEmail(email)) return "Enter a valid email address.";
            const passwordError = validatePassword(password);
            if (passwordError) return passwordError;
            if (password !== confirmPassword) return "Passwords do not match.";
            if (formData.get("consent") !== "on") return "You must agree to continue.";
            if (phone.length > 30) return "Phone must be at most 30 characters.";

            const result = await createUser({ name, email, password, phone });
            if (!result.ok) return result.error;
            redirect(`/login?${new URLSearchParams({ created: "1", next: destination })}`);
          }}
          googleAction={async () => {
            "use server";
            const url = await signIn("google", { redirect: false, redirectTo: destination })
              .catch(() => null);
            if (!url) return "Could not continue with Google. Try again.";
            redirect(url);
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
              minLength={2}
              maxLength={80}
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
              maxLength={254}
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
              maxLength={30}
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
        </AuthForms>

        <p className="auth-footer">
          Already have an account? <Link href={loginHref}>Sign in</Link>
        </p>
      </section>
    </main>
  );
}
