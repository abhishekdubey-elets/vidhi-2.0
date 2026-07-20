"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Building2, Check, Eye, EyeOff, LockKeyhole, Mail, UserRound } from "lucide-react";
import { ApiError, persistSession } from "@/lib/api/client";
import { signup } from "@/lib/api/endpoints";
import { AuthShell } from "@/components/auth/auth-shell";
import { ErrorBanner } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Mirrors the backend's own rule: 8–256 characters. */
const MIN_PASSWORD_LENGTH = 8;

export default function SignupPage() {
  const router = useRouter();

  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [organizationName, setOrganizationName] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<ApiError | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  const passwordLongEnough = password.length >= MIN_PASSWORD_LENGTH;
  const canSubmit = email.trim().length > 0 && organizationName.trim().length > 0 && passwordLongEnough;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const session = await signup({
        name: name.trim() || null,
        email: email.trim(),
        password,
        organization_name: organizationName.trim()
      });
      persistSession(session);
      router.push("/dashboard");
    } catch (caught) {
      setError(
        caught instanceof ApiError
          ? caught
          : new ApiError("Unable to create your account. Please try again.", 500)
      );
      setSubmitting(false);
    }
  }

  return (
    <AuthShell
      title="Create your workspace"
      subtitle="Signup creates your account and a new organization you own."
      footer={
        <>
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-primary transition hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form className="space-y-4" onSubmit={onSubmit}>
        <Field label="Organization name" htmlFor="signup-org" required>
          <div className="relative">
            <Building2
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="signup-org"
              className="pl-9"
              value={organizationName}
              onChange={(event) => setOrganizationName(event.target.value)}
              placeholder="Acme Engineering"
              autoComplete="organization"
              maxLength={255}
              required
              autoFocus
            />
          </div>
        </Field>

        <Field label="Your name" htmlFor="signup-name">
          <div className="relative">
            <UserRound
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="signup-name"
              className="pl-9"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Optional"
              autoComplete="name"
              maxLength={255}
            />
          </div>
        </Field>

        <Field label="Email" htmlFor="signup-email" required>
          <div className="relative">
            <Mail
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="signup-email"
              className="pl-9"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@company.com"
              autoComplete="email"
              required
            />
          </div>
        </Field>

        <Field label="Password" htmlFor="signup-password" required>
          <div className="relative">
            <LockKeyhole
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              id="signup-password"
              className="pl-9 pr-9"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              minLength={MIN_PASSWORD_LENGTH}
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
          <p
            className={cn(
              "mt-1.5 flex items-center gap-1.5 text-xs transition-colors",
              password.length === 0
                ? "text-subtle-foreground"
                : passwordLongEnough
                  ? "text-success"
                  : "text-warning"
            )}
          >
            {passwordLongEnough ? <Check className="size-3" aria-hidden /> : null}
            At least {MIN_PASSWORD_LENGTH} characters
          </p>
        </Field>

        {error ? (
          <ErrorBanner
            title={error.isOffline ? "Cannot reach the API" : "Could not create account"}
            description={error.message}
          />
        ) : null}

        <Button
          className="w-full"
          size="lg"
          type="submit"
          loading={submitting}
          loadingText="Creating workspace…"
          disabled={!canSubmit}
        >
          Create workspace
          <ArrowRight />
        </Button>

        <p className="text-center text-2xs leading-4 text-subtle-foreground">
          You will be the organization admin and can invite teammates afterwards.
        </p>
      </form>
    </AuthShell>
  );
}
