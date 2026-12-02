import { Building2, CalendarDays, CircleCheck, FileText, FolderKanban, Target, User, Users } from "lucide-react";
import type { ObjectType } from "@/lib/ontology";
import { cn } from "@/lib/utils";

export const TYPE_ICON: Record<ObjectType, React.ElementType> = {
  project: FolderKanban,
  task: CircleCheck,
  document: FileText,
  meeting: CalendarDays,
  plan: Target,
  person: User,
  team: Users,
  customer: Building2,
};

export function TypeIcon({ type, className }: { type: ObjectType; className?: string }) {
  const Icon = TYPE_ICON[type];
  return <Icon className={cn("text-muted-foreground size-4 shrink-0", className)} aria-hidden />;
}
