import { requireUser } from "@/lib/session";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProfileForm } from "./profile-form";

export default async function ProfileStep() {
  const user = await requireUser();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Tell us about you</CardTitle>
        <CardDescription>
          Your team decides where shared context lands, so teammates (and their agents) can pick up where you left off.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ProfileForm defaults={{ name: user.name, role: user.role ?? "", team: user.team ?? "" }} />
      </CardContent>
    </Card>
  );
}
