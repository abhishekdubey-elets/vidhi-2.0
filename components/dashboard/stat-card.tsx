import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";

export function StatCard({
  label,
  value,
  detail,
  tone
}: {
  label: string;
  value: string;
  detail: string;
  tone: "green" | "cyan" | "amber";
}) {
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-start justify-between gap-3">
          <span className="text-sm text-muted-foreground">{label}</span>
          <Badge tone={tone}>{detail}</Badge>
        </div>
        <div className="mt-4 text-2xl font-semibold tracking-tight">{value}</div>
      </CardContent>
    </Card>
  );
}
