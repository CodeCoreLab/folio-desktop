import { describe, expect, it } from "vitest";
import { checkPlugin } from "./plugin-check";
import { manifestAsRead } from "./manifest-as-read";

function plugin(manifest: Record<string, unknown>, host: string) {
  const parsed = manifestAsRead({
    id: "local.demo",
    name: "Demo",
    version: "0.1.0",
    publisher: "local",
    description: "A demo.",
    engines: { folio: ">=1.3.0" },
    main: "host.js",
    permissions: [],
    ...manifest,
  });
  return checkPlugin(parsed, [
    { path: "folio-plugin.json", text: "{}" },
    { path: "host.js", text: host },
  ]);
}

describe("checkPlugin", () => {
  it("passes a plugin that registers what it declares and asks for what it uses", () => {
    expect(
      plugin(
        {
          permissions: ["editor.read"],
          contributes: {
            commands: [{ command: "local.demo.count", title: "Count" }],
          },
        },
        `exports.activate = (ctx) => {
          // document.body is the frame's, so this plugin never touches it.
          ctx.subscriptions.push(folio.commands.register("local.demo.count", async () => {
            const text = await folio.editor.getText();
            window.setTimeout(() => folio.ui.message(String(text.length)), 0);
            await ctx.storage.global.set("last", text.length);
          }));
        };`,
      ),
    ).toEqual([]);
  });

  it("flags DOM code in host.js, which draws only in its hidden frame", () => {
    expect(
      plugin({}, `const b = document.createElement("button");`),
    ).toContainEqual({ kind: "dom" });
    expect(plugin({}, `window.addEventListener("x", f);`)).toContainEqual({
      kind: "dom",
    });
  });

  it("flags a call whose permission the manifest leaves out", () => {
    expect(
      plugin(
        { permissions: ["files.write"] },
        `folio.editor.insertText("x"); folio.files.writeText("a.md", "");`,
      ),
    ).toEqual([{ kind: "permission", permission: "editor.write" }]);
  });

  it("counts writing files as reading them too, and completions as reading the editor", () => {
    expect(
      plugin(
        { permissions: ["files.write"] },
        `folio.files.writeText("a.md", ""); folio.editor.registerCompletion({});`,
      ),
    ).toEqual([{ kind: "permission", permission: "editor.read" }]);
  });

  it("flags a call through a variable that holds a namespace", () => {
    expect(plugin({}, `const ed = folio.editor;\ned.getText();`)).toEqual([
      { kind: "permission", permission: "editor.read" },
    ]);
    expect(plugin({}, `let n = 0, ed = folio.editor;\ned.getText();`)).toEqual(
      [{ kind: "permission", permission: "editor.read" }],
    );
  });

  it("flags a call through a destructured namespace", () => {
    expect(
      plugin({}, `const { files } = folio;\nfiles.writeText(path, text);`),
    ).toEqual([
      { kind: "permission", permission: "files.read" },
      { kind: "permission", permission: "files.write" },
    ]);
  });

  it("flags a call through a destructured namespace given a new name", () => {
    expect(plugin({}, `const { editor: ed } = folio;\ned.getText();`)).toEqual(
      [{ kind: "permission", permission: "editor.read" }],
    );
  });

  it("reads a name the plugin did not take from folio as its own", () => {
    expect(plugin({}, `const files = [];\nfiles.find((f) => f);`)).toEqual([]);
  });

  it("flags a menu condition that reads a key Folio never sets", () => {
    expect(
      plugin(
        {
          contributes: {
            commands: [{ command: "local.demo.add", title: "Add" }],
            menus: {
              "file/context": [
                { command: "local.demo.add", when: "resourceExtname == .pdf" },
                {
                  command: "local.demo.add",
                  when: "fileExtension == .md && !isMac",
                },
                // Its own key, set with commands.setContext.
                { command: "local.demo.add", when: "local.demo.focus" },
              ],
            },
          },
        },
        `folio.commands.register("local.demo.add", f);`,
      ),
    ).toEqual([{ kind: "when", key: "resourceExtname" }]);
  });

  it("flags a declared command or tab the code never registers", () => {
    expect(
      plugin(
        {
          contributes: {
            commands: [
              { command: "local.demo.add", title: "Add" },
              { command: "local.demo.joined", title: "Joined" },
            ],
            sidebarTabs: [
              { id: "local.demo.panel", title: "Panel", type: "webview" },
            ],
          },
        },
        `folio.commands.register("local.demo.add", f);
         folio.commands.register(ctx.plugin.id + ".joined", g);`,
      ),
    ).toEqual([{ kind: "unregistered", id: "local.demo.panel" }]);
  });

  it("reads nothing for a plugin with no code", () => {
    expect(plugin({ main: undefined }, `document.body`)).toEqual([]);
  });
});
