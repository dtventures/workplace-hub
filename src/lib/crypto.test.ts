import { describe, expect, it } from "vitest";
import { decrypt, encrypt, sign, unsign } from "./crypto";

describe("crypto", () => {
  it("round-trips encrypted tokens and rejects the wrong key", () => {
    const c = encrypt("xoxp-secret", "k1");
    expect(c).not.toContain("xoxp");
    expect(decrypt(c, "k1")).toBe("xoxp-secret");
    expect(() => decrypt(c, "k2")).toThrow();
  });

  it("signs and verifies cookies", () => {
    const s = sign("user-1:123", "k1");
    expect(unsign(s, "k1")).toBe("user-1:123");
    expect(unsign(s.replace("user-1", "user-2"), "k1")).toBeNull();
    expect(unsign(s, "k2")).toBeNull();
  });
});
