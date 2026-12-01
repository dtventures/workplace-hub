import Link from "next/link";
import { requireUser } from "@/lib/session";
import { isAdmin, teamOf } from "@/lib/repo";
import { listAudit, listMembers } from "@/lib/audit";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { RoleSelect } from "@/components/hub/review-client";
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
  { id: "members", label: "Members" },
  { id: "audit", label: "Audit log" },
];

const VIA: Record<string, string> = { web: "Web", api: "API", mcp: "MCP", agent: "Agent", system: "Hub" };
const ACTION: Record<string, string> = {
  "doc.update_suggested": "Suggested a doc update",
  "doc.update_approved": "Approved a doc update",
  "doc.update_dismissed": "Dismissed a doc update",
  "doc.restored": "Restored a doc version",
  "member.role_changed": "Changed a role",
  "mcp.connected": "Connected an MCP client",
  "skill.run_completed": "Completed a skill run",
  "skill.run_approved": "Approved a skill result",
  "skill.run_sent_back": "Sent a skill result back",
  "skill.review_on": "Turned on review for a skill",
  "skill.review_off": "Turned off review for a skill",
};
const describe = (a: string) => ACTION[a] ?? (a.startsWith("tool.") ? `Called ${a.slice(5)}` : a);

export default async function SettingsPage() {
  const user = await requireUser();
  const apps = connectorSummaries(user.id);
  const connected = apps.filter((c) => c.connection);
  const admin = isAdmin(user);
  const members = listMembers();
  const log = admin ? listAudit(user, { limit: 100 }) : [];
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
          <section id="members" className="max-w-3xl scroll-mt-20 space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Members</h2>
              <p className="text-muted-foreground text-sm">
                Admins manage roles and read the audit log. Members see what their sharing settings and teams allow. Single sign-on and
                automatic provisioning (SSO, SCIM) plug in here once you connect an identity provider.
              </p>
            </div>
            <Card className="py-0">
              <Table data-testid="members">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead className="hidden sm:table-cell">Team</TableHead>
                    <TableHead>Role</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {members.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell>
                        <div className="font-medium">{m.name}</div>
                        <div className="text-muted-foreground text-xs">{m.email}</div>
                      </TableCell>
                      <TableCell className="hidden sm:table-cell">{m.team ?? "None"}</TableCell>
                      <TableCell>
                        {admin ? (
                          <RoleSelect userId={m.id} access={m.access} />
                        ) : (
                          <Badge variant={m.access === "admin" ? "default" : "outline"}>{m.access === "admin" ? "Admin" : "Member"}</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </section>
          <section id="audit" className="scroll-mt-20 space-y-4">
            <div>
              <h2 className="text-lg font-semibold">Audit log</h2>
              <p className="text-muted-foreground text-sm">
                Who did what and from where: the web app, the API, MCP clients such as Claude or Cursor, or the hub itself.
              </p>
            </div>
            {!admin ? (
              <p className="text-muted-foreground text-sm">Only admins can read the audit log.</p>
            ) : log.length === 0 ? (
              <p className="text-muted-foreground text-sm">Nothing logged yet.</p>
            ) : (
              <Card className="py-0">
                <Table data-testid="audit-log">
                  <TableHeader>
                    <TableRow>
                      <TableHead>When</TableHead>
                      <TableHead>Who</TableHead>
                      <TableHead>What</TableHead>
                      <TableHead className="hidden md:table-cell">Details</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {log.map((a) => (
                      <TableRow key={a.id}>
                        <TableCell className="text-muted-foreground text-xs whitespace-nowrap">{a.created_at.slice(0, 16)} UTC</TableCell>
                        <TableCell className="text-sm">
                          {a.actor_label}
                          <Badge variant="outline" className="ml-1.5 text-[10px]">
                            {VIA[a.via] ?? a.via}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm">{describe(a.action)}</TableCell>
                        <TableCell className="text-muted-foreground hidden max-w-xs truncate text-xs md:table-cell">
                          {Object.entries(a.detail)
                            .map(([k, v]) => `${k}: ${String(v)}`)
                            .join(" · ")}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Card>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
