import { Boxes } from "lucide-react";
import Link from "next/link";
import { requireUser } from "@/lib/session";
import { OnboardingSteps } from "@/components/onboarding-steps";
import { UserMenu } from "@/components/user-menu";

export const dynamic = "force-dynamic";

export default async function OnboardingLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  return (
    <div className="bg-background min-h-svh">
      <header className="bg-sidebar border-b">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <div className="bg-primary text-primary-foreground flex size-7 items-center justify-center rounded-md">
              <Boxes className="size-4" />
            </div>
            Workplace Hub
          </Link>
          <UserMenu user={user} />
        </div>
      </header>
      <main className="mx-auto max-w-4xl space-y-8 px-4 pt-8 pb-28">
        <OnboardingSteps />
        {children}
      </main>
    </div>
  );
}
