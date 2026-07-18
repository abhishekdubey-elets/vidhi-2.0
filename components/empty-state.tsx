import { AlertCircle, Database, ShieldAlert } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";

const icons = {
  empty: Database,
  auth: ShieldAlert,
  error: AlertCircle,
  todo: AlertCircle
};

export function EmptyState({
  title,
  description,
  kind = "empty"
}: {
  title: string;
  description: string;
  kind?: keyof typeof icons;
}) {
  const Icon = icons[kind];

  return (
    <Card>
      <CardContent className="grid min-h-56 place-items-center p-8 text-center">
        <div>
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-md border border-border bg-white/[0.04] text-primary">
            <Icon className="h-5 w-5" />
          </div>
          <h3 className="mt-4 text-lg font-semibold">{title}</h3>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-muted-foreground">{description}</p>
        </div>
      </CardContent>
    </Card>
  );
}
