import { redirect } from "next/navigation";
import { requireUser } from "@/lib/session";
import { teamOf } from "@/lib/repo";
import { connectorSummaries } from "@/lib/connectors/summary";
import { SharingForm } from "@/components/sharing-form";

export default async function SharingStep() {
  const user = await requireUser();
  const connected = connectorSummaries(user.id).filter((c) => c.connection);
  if (!connected.length) redirect("/onboarding/tools");
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Choose what&apos;s shared</h1>
        <p className="text-muted-foreground">
          Every piece of context is routed to a place in the hub. <strong>Just me</strong> stays in your space and is only
          read by your own agents. <strong>My team</strong> lets teammates&apos; agents build on it. You can change this any
          time.
        </p>
      </div>
      <SharingForm connectors={connected} handle={user.handle} team={teamOf(user)} />
    </div>
  );
}
