import { redirect } from "next/navigation";
import { Boxes } from "lucide-react";
import { currentUser } from "@/lib/session";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { SignInForm } from "./signin-form";

export const dynamic = "force-dynamic";

export default async function SignInPage() {
  const user = await currentUser();
  if (user) redirect("/");
  return (
    <main className="bg-background flex min-h-svh items-center justify-center p-4">
      <div className="w-full max-w-sm space-y-6">
        <div className="flex items-center justify-center gap-2 text-lg font-semibold">
          <div className="bg-primary text-primary-foreground flex size-8 items-center justify-center rounded-md">
            <Boxes className="size-4" />
          </div>
          Workplace Hub
        </div>
        <Card>
          <CardHeader>
            <CardTitle className="text-xl">Welcome aboard</CardTitle>
            <CardDescription>
              Sign in with your work email. Next you&apos;ll connect your tools so your context, and your agents, live in one
              shared place.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SignInForm />
          </CardContent>
        </Card>
        <p className="text-muted-foreground text-center text-xs">
          Email sign-in is a development stand-in. Swap in Google or Okta SSO before launch.
        </p>
      </div>
    </main>
  );
}
