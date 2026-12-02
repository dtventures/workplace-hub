import { notFound } from "next/navigation";
import { requireUser } from "@/lib/session";
import { getConnector } from "@/lib/connectors/registry";
import { NangoConnect } from "@/components/nango-connect";

export const dynamic = "force-dynamic";

/** Opens Nango Connect UI for one app, then finishes the connection in the hub. */
export default async function ConnectPage({ params, searchParams }: { params: Promise<{ connector: string }>; searchParams: Promise<{ state?: string }> }) {
  await requireUser();
  const c = getConnector((await params).connector);
  const { state } = await searchParams;
  if (!c?.nango || !state) notFound();
  return (
    <main className="mx-auto flex min-h-svh max-w-md items-center px-4">
      <NangoConnect id={c.id} name={c.name} brand={c.brand} state={state} />
    </main>
  );
}
