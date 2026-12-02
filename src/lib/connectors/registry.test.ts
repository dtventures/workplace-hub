import { describe, expect, it } from "vitest";
import { connectors, defaultStreamSettings, enabledStreams, getConnector } from "./registry";

describe("connector registry", () => {
  it("keeps Slack DMs off by default and private-only", () => {
    const slack = getConnector("slack")!;
    const settings = defaultStreamSettings(slack);
    expect(settings.dms).toBe("off");
    expect(enabledStreams(settings)).not.toContain("dms");
    expect(slack.streams.find((s) => s.id === "dms")?.allowedVisibilities).toEqual(["private"]);
    // DM scopes aren't part of the base request, so connecting Slack never asks for DM access.
    expect(slack.oauth.scopes.some((s) => s.startsWith("im:") || s.startsWith("mpim:"))).toBe(false);
  });

  it("mock data respects stream choices", () => {
    const slack = getConnector("slack")!;
    const profile = { name: "Ana Rivera", email: "ana@acme.com", team: "Platform" };
    expect(slack.mock(profile, { streams: ["channels", "messages"] }).items.some((i) => i.stream === "dms")).toBe(false);
    expect(slack.mock(profile, { streams: ["dms"] }).items.every((i) => i.stream === "dms")).toBe(true);
  });

  it("every stream has a valid default", () => {
    for (const c of connectors)
      for (const s of c.streams)
        if (s.allowedVisibilities) expect(s.allowedVisibilities).toContain(s.defaultVisibility);
  });
});
