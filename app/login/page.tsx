"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Eye, EyeOff, LockKeyhole, Mail } from "lucide-react";
import { ApiError, persistSession } from "@/lib/api/client";
import { login } from "@/lib/api/endpoints";
import { AuthShell } from "@/components/auth/auth-shell";
import { ErrorBanner } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";

export default function LoginPage() {
  const router = useRouter();

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [organizationSlug, setOrganizationSlug] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const session = await login({
        email: email.trim(),
        password,
        organization_slug: organizationSlug.trim() || null
      });
      persistSession(session);
      router.push("/dashboard");
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught : new ApiError("Unable to sign in. Please try again.", 500)
      );
      // Keep the button enabled again only on failure — success navigates away.
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Sign in"
      subtitle="Access your QA automation workspace."
      footer={
        <>
          Need an account?{" "}
          <Link href="/signup" className="font-medium text-primary transition hover:underline">
            Create one
          </Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={onSubmit}>
        <Field label="Email" htmlFor="login-email" required>
          <div className="relative">
            <Mail
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="login-email"
              className="pl-9"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              placeholder="you@company.com"
              required
              autoFocus
            />
          </div>
        </Field>

        <Field label="Password" htmlFor="login-password" required>
          <div className="relative">
            <LockKeyhole
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="login-password"
              className="pl-9 pr-9"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((current) => !current)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute right-2 top-1/2 grid size-6 -translate-y-1/2 place-items-center rounded text-muted-foreground transition hover:bg-surface-3 hover:text-foreground"
            >
              {showPassword ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </button>
          </div>
        </Field>

        <Field
          label="Organization slug"
          htmlFor="login-org"
          hint="Only needed if you belong to more than one organization."
        >
          <Input
            id="login-org"
            value={organizationSlug}
            onChange={(event) => setOrganizationSlug(event.target.value)}
            placeholder="Optional"
            autoComplete="organization"
          />
        </Field>

        {error ? (
          <ErrorBanner
            title={error.isOffline ? "Cannot reach the API" : "Sign in failed"}
            description={error.message}
          />
        ) : null}

        <Button className="w-full" size="lg" type="submit" loading={submitting} loadingText="Signing in…">
          Continue
          <ArrowRight />
        </Button>
      </form>
    </AuthShell>
  );
}
