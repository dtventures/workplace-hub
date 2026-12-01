"use client";

import { useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";

/** Shows the outcome of an OAuth round-trip (?connected=… / ?error=…) once, then cleans the URL. */
export function ReturnToast() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    const connected = params.get("connected");
    const error = params.get("error");
    if (!connected && !error) return;
    if (connected) toast.success(`${connected} connected. Context is flowing into the hub.`);
    if (error) toast.error(error);
    router.replace(pathname, { scroll: false });
  }, [params, router, pathname]);
  return null;
}
