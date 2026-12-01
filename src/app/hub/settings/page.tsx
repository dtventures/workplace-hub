import Link from "next/link";
import { requireUser } from "@/lib/session";
import { teamOf } from "@/lib/repo";
import { connectorSummaries } from "@/lib/connectors/summary";
import { CATALOG } from "@/lib/connectors/catalog";
import { AppsDirectory } from "@/components/apps-directory";
import { SharingForm } from "@/components/sharing-form";
import { ProfileForm } from "@/app/onboarding/profile/profile-form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export const dynamic = "force-dynamic";

const SECTIONS = [
  { id: "apps", label: "Apps" },
  { id: "sharing", label: "Sharing" },
  { id: "profile", label: "Profile" },
];

export default async function SettingsPage() {
  const user = await requireUser();
  const apps = connectorSummaries(user.id);
  const connected = apps.filter((c) => c.connection);
  return (
    <main className="mx-auto max-w-7xl px-4 py-6">
      <div className="grid gap-6 lg:grid-cols-[200px_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-20 lg:self-start">
          <h1 className="mb-3 text-xl font-semibold tracking-tight">Settings</h1>
          <nav className="-mx-4 flex gap-1 overflow-x-auto px-4 lg:mx-0 lg:flex-col lg:px-0">
            {SECTIONS.map((s) => (
              <Link key={s.id} href={`#${s.id}`} className="text-muted-foreground hover:text-foreground hover:bg-accent/60 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap">
                {s.label}
              </Link>
            ))}
          </nav>
        </aside>
        <div className="min-w-0 space-y-10">
          <section id="apps" className="scroll-mt-20 space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Apps</h2>
              <p className="text-muted-foreground text-sm">
                {connected.length} connected. Add more any time; new items are organized into Memory as they sync.
              </p>
            </div>
            <AppsDirectory apps={apps} catalog={CATALOG} returnTo="/hub/settings" title="Your apps" />
          </section>
          <section id="sharing" className="max-w-3xl scroll-mt-20 space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Sharing</h2>
              <p className="text-muted-foreground text-sm">Who can see what each app brings in. Changing it re-syncs that app.</p>
            </div>
            {connected.length ? (
              <SharingForm connectors={connected} handle={user.handle} team={teamOf(user)} mode="hub" />
            ) : (
              <p className="text-muted-foreground text-sm">Connect an app first.</p>
            )}
          </section>
          <section id="profile" className="max-w-3xl scroll-mt-20">
            <Card>
              <CardHeader>
                <CardTitle>Profile</CardTitle>
                <CardDescription>Your team decides where shared memory lands and which skills and workflows you start with.</CardDescription>
              </CardHeader>
              <CardContent>
                <ProfileForm mode="settings" defaults={{ name: user.name, role: user.role ?? "", team: user.team ?? "" }} />
              </CardContent>
            </Card>
          </section>
        </div>
      </div>
    </main>
  );
}
