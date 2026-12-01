import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * SSRF guard for the scrape tool: only public http(s) hosts. Blocks loopback, private,
 * link-local (cloud metadata), CGNAT, multicast and unique-local ranges, after DNS resolution.
 */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return v6 === "::1" || v6 === "::" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe80") || v6.startsWith("ff");
}

const blocked = (msg: string) => Object.assign(new Error(msg), { status: 400 });

export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw blocked("Not a valid URL");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw blocked("Only http and https URLs can be fetched");
  if (url.username || url.password) throw blocked("URLs with credentials aren't allowed");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addrs = isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateAddress(a.address))) throw blocked("That address isn't reachable from the hub");
  return url;
}
