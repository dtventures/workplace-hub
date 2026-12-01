import { cn } from "@/lib/utils";

export function ConnectorLogo({
  brand,
  className,
}: {
  brand: { color: string; monogram: string };
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg text-sm font-semibold text-white", className)}
      style={{ backgroundColor: brand.color }}
    >
      {brand.monogram}
    </div>
  );
}
