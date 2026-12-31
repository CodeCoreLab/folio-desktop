import { describe, expect, it } from "vitest";
import { manifestAsRead } from "./store/manifest-as-read";
import { desktopOnly, offeredHere } from "./plugin-platform";

const tool = { name: "search", description: "Searches the web." };
const manifest = (id: string, extra: object) =>
  manifestAsRead({
    id,
    name: id,
    version: "1.0.0",
    publisher: "codecorelab",
    engines: { folio: ">=1.3.0" },
    platforms: ["desktop", "ios"],
    main: "host.js",
    ...extra,
  });

// Keenable gives only tools and says it needs Folio AI; Heading Numbers
// gives tools too but does without; a plugin may say so though it gives
// more than tools, and the store goes by what it says.
const keenable = manifest("codecorelab.keenable", {
  needsFolioAi: true,
  contributes: { aiTools: [tool] },
});
const headingNumbers = manifest("codecorelab.heading-numbers", {
  contributes: {
    aiTools: [tool],
    settings: [{ key: "on", type: "boolean", default: true, title: "On" }],
  },
});
const aiPanel = manifest("a.ai-panel", {
  needsFolioAi: true,
  contributes: {
    sidebarTabs: [{ id: "a.ai-panel.t", title: "T", type: "list" }],
  },
});
const toolsOnly = manifest("a.tools", { contributes: { aiTools: [tool] } });

describe("plugins that need Folio AI", () => {
  it("aren't offered where there is none, and are where there is", () => {
    expect(offeredHere(keenable, false)).toBe(false);
    expect(offeredHere(aiPanel, false)).toBe(false);
    expect(offeredHere(keenable, true)).toBe(true);
    expect(offeredHere(aiPanel, true)).toBe(true);
  });

  it("are the ones that say so, whatever they contribute", () => {
    expect(offeredHere(headingNumbers, false)).toBe(true);
    expect(offeredHere(toolsOnly, false)).toBe(true);
  });
});

describe("the store's computer-only mark", () => {
  it("goes on a plugin whose platforms leave out ios", () => {
    expect(desktopOnly(manifest("a.b", { platforms: ["desktop"] }))).toBe(true);
    expect(desktopOnly(keenable)).toBe(false);
  });
});
