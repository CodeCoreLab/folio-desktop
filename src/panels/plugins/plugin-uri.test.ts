import { describe, expect, it } from "vitest";
import { parseFolioUri } from "./plugin-uri";

describe("parseFolioUri", () => {
  it("names the plugin and gives it the path and query", () => {
    expect(
      parseFolioUri("folio://codecorelab.zotero/item?key=AB12&page=3"),
    ).toEqual({
      kind: "plugin",
      plugin: "codecorelab.zotero",
      path: "/item",
      query: { key: "AB12", page: "3" },
    });
  });

  it("decodes the path, and gives / when there is none", () => {
    const path = (link: string) => {
      const uri = parseFolioUri(link);
      return uri?.kind === "plugin" ? uri.path : null;
    };
    expect(path("folio://a.b/clip%20this")).toBe("/clip this");
    expect(path("folio://a.b")).toBe("/");
  });

  it("reads a command link: the command, and its query", () => {
    expect(parseFolioUri("folio://command/jane.count.run?scope=all")).toEqual(
      {
        kind: "command",
        command: "jane.count.run",
        query: { scope: "all" },
      },
    );
    expect(parseFolioUri("folio://command/")).toBeNull();
    expect(parseFolioUri("folio://command/a b")).toBeNull();
  });

  it("takes nothing that isn't a link it knows", () => {
    expect(parseFolioUri("https://a.b/x")).toBeNull();
    expect(parseFolioUri("folio://noperiod/x")).toBeNull();
    expect(parseFolioUri("not a url")).toBeNull();
  });
});
