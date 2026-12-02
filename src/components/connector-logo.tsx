import { LOGOS } from "@/lib/connectors/logos";
import { cn } from "@/lib/utils";

/**
 * An app's real logo on a white tile, like an app icon, so it reads in light and dark mode.
 * Apps we don't have a mark for show a coloured monogram tile instead.
 */
export function ConnectorLogo({
  id,
  brand,
  className,
}: {
  id?: string;
  brand: { color: string; monogram: string };
  className?: string;
}) {
  const logo = id ? LOGOS[id] : undefined;
  if (logo)
    return (
      <div
        aria-hidden
        data-logo={id}
        className={cn("flex size-10 shrink-0 items-center justify-center rounded-lg border border-black/5 bg-white shadow-xs", className)}
      >
        {/* Static SVG from our own logos table, never user input. */}
        <svg viewBox={logo.viewBox} className="size-[64%]" dangerouslySetInnerHTML={{ __html: logo.body }} />
      </div>
    );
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
