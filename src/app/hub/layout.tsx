import Link from "next/link";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Boxes, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/session";
import { recentEvents } from "@/lib/repo";
import { ReturnToast } from "@/components/return-toast";
import { UserMenu } from "@/components/user-menu";
import { LiveProvider } from "@/components/hub/live";
import { PresenceStack } from "@/components/hub/presence";
import { HubNav } from "@/components/hub/hub-nav";

export const dynamic = "force-dynamic";

export default async function HubLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  if (!user.onboarded_at) redirect("/onboarding/tools");
  return (
    <LiveProvider initialEvents={recentEvents(user)}>
      <Suspense>
        <ReturnToast />
      </Suspense>
      <div className="bg-background min-h-svh">
        <header className="bg-sidebar/80 sticky top-0 z-10 border-b backdrop-blur">
          <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4">
            <Link href="/hub" className="flex items-center gap-2 font-semibold">
              <div className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-md">
                <Boxes className="size-4" />
              </div>
              <span className="hidden lg:inline">Workplace Hub</span>
            </Link>
            <Suspense>
              <HubNav />
            </Suspense>
            <div className="ml-auto flex items-center gap-4">
              <div className="hidden md:block">
                <PresenceStack />
              </div>
              <Button variant="ghost" size="icon" asChild>
                <Link href="/hub/settings" aria-label="Settings" title="Settings">
                  <Settings />
                </Link>
              </Button>
              <UserMenu user={user} />
            </div>
          </div>
        </header>
        {children}
      </div>
    </LiveProvider>
  );
}
