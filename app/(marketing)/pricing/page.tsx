import Link from "next/link";
import { EmptyState } from "@/components/empty-state";

export default function PricingPage() {
  return (
    <main className="mx-auto max-w-5xl px-4 py-16 md:px-8">
      <Link href="/" className="text-sm text-muted-foreground">QAutoAI</Link>
      <h1 className="mt-6 text-4xl font-semibold tracking-tight">Pricing</h1>
      <div className="mt-10">
        <EmptyState
          kind="todo"
          title="TODO: connect billing plans"
          description="Pricing must come from Stripe or persisted subscription-plan records. This page intentionally does not display hardcoded plan names, limits, or prices."
        />
      </div>
    </main>
  );
}
