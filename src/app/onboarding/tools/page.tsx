import Link from "next/link";
import { Suspense } from "react";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { requireUser } from "@/lib/session";
import { connectorSummaries } from "@/lib/connectors/summary";
import { ConnectorCard } from "@/components/connector-card";
import { ReturnToast } from "@/components/return-toast";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

export default async function ToolsStep() {
  const user = await requireUser();
  const all = connectorSummaries(user.id);
  const connected = all.filter((c) => c.connection).length;
  const categories = [...new Set(all.map((c) => c.category))];

  return (
    <div className="space-y-6">
      <Suspense>
        <ReturnToast />
      </Suspense>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Connect your tools</h1>
        <p className="text-muted-foreground">
          Each tool feeds context into the shared hub. You choose what&apos;s shared, and with whom, on the next step.
        </p>
        <div className="flex items-center gap-3 pt-2">
          <Progress value={(connected / all.length) * 100} className="max-w-xs" />
          <span className="text-muted-foreground text-sm">
            {connected} of {all.length} connected
          </span>
        </div>
      </div>

      {categories.map((cat) => (
        <section key={cat} className="space-y-3">
          <h2 className="text-muted-foreground text-sm font-medium">{cat}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {all
              .filter((c) => c.category === cat)
              .map((c) => (
                <ConnectorCard key={c.id} c={c} returnTo="/onboarding/tools" />
              ))}
          </div>
        </section>
      ))}

      <div className="flex justify-between">
        <Button variant="ghost" asChild>
          <Link href="/onboarding/profile">
            <ArrowLeft /> Back
          </Link>
        </Button>
        <Button asChild disabled={connected === 0}>
          <Link href={connected ? "/onboarding/sharing" : "#"} aria-disabled={connected === 0}>
            {connected ? "Continue" : "Connect at least one tool"} <ArrowRight />
          </Link>
        </Button>
      </div>
    </div>
  );
}
