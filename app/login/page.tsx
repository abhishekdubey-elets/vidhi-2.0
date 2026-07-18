"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { ArrowRight, CheckCircle2, Loader2, LockKeyhole, Mail } from "lucide-react";
import { apiBaseUrl, persistAuthSession, readApiError, type AuthResponse } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organizationSlug, setOrganizationSlug] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    setIsSubmitting(true);

    try {
      const response = await fetch(`${apiBaseUrl}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email,
          password,
          organization_slug: organizationSlug.trim() || null
        })
      });

      if (!response.ok) {
        setError(await readApiError(response));
        return;
      }

      const session = (await response.json()) as AuthResponse;
      persistAuthSession(session);
      setSuccess("Login successful. Redirecting to your dashboard...");
      window.setTimeout(() => router.push("/dashboard"), 900);
    } catch {
      setError("Unable to reach the QAutoAI API.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="min-h-screen px-4 py-8 md:px-8">
      <div className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-6xl items-center justify-center">
        <div className="w-full max-w-md">
          <Link href="/" className="mb-8 flex items-center gap-2 text-sm font-semibold">
            <span className="grid h-8 w-8 place-items-center rounded-md bg-primary text-primary-foreground">Q</span>
            QAutoAI
          </Link>

          <Card className="bg-white/[0.035]">
            <CardHeader>
              <CardTitle>Log in</CardTitle>
              <p className="text-sm leading-6 text-muted-foreground">Access your QA automation workspace.</p>
            </CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={handleSubmit}>
                <label className="block space-y-2 text-sm">
                  <span className="text-muted-foreground">Email</span>
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-9"
                      type="email"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      autoComplete="email"
                      required
                    />
                  </div>
                </label>

                <label className="block space-y-2 text-sm">
                  <span className="text-muted-foreground">Password</span>
                  <div className="relative">
                    <LockKeyhole className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-9"
                      type="password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
                      required
                    />
                  </div>
                </label>

                <label className="block space-y-2 text-sm">
                  <span className="text-muted-foreground">Organization slug</span>
                  <Input
                    value={organizationSlug}
                    onChange={(event) => setOrganizationSlug(event.target.value)}
                    placeholder="Optional"
                    autoComplete="organization"
                  />
                </label>

                {error && (
                  <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-red-200">
                    {error}
                  </div>
                )}

                {success && (
                  <div className="flex items-center gap-2 rounded-md border border-primary/35 bg-primary/10 px-3 py-2 text-sm text-primary">
                    <CheckCircle2 className="h-4 w-4" />
                    {success}
                  </div>
                )}

                <Button className="w-full" size="lg" type="submit" disabled={isSubmitting}>
                  {isSubmitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
                  Continue
                </Button>
              </form>

              <p className="mt-6 text-center text-sm text-muted-foreground">
                Need an account?{" "}
                <Link href="/signup" className="text-primary hover:text-primary/80">
                  Sign up
                </Link>
              </p>
            </CardContent>
          </Card>
        </div>
      </div>
    </main>
  );
}
