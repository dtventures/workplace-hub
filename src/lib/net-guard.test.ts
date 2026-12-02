import { describe, expect, it } from "vitest";
import { assertPublicUrl, isPrivateAddress } from "./net-guard";

describe("scrape SSRF guard", () => {
  it("flags private and metadata addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "::ffff:127.0.0.1"])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ["8.8.8.8", "1.1.1.1", "2606:4700:4700::1111"]) expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it("rejects bad schemes and literal private hosts", async () => {
    await expect(assertPublicUrl("file:///etc/passwd")).rejects.toThrow();
    await expect(assertPublicUrl("http://169.254.169.254/latest")).rejects.toThrow();
    await expect(assertPublicUrl("http://[::1]:3000/")).rejects.toThrow();
    await expect(assertPublicUrl("http://user:pw@8.8.8.8/")).rejects.toThrow();
  });
});
