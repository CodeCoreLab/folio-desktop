// Clipboard History: what the user copied or cut in a document (env.onDidCopy),
// the newest first, kept with the plugin's global data. A click puts an
// entry in at the caret; right-click copies it again or takes it away.
let ctx;
let list;
const t = (key, ...args) => folio.l10n.t(key, ...args);
const KEY = "entries";
const MAX_ENTRIES = 30;
const MAX_LENGTH = 50000;
const PREVIEW = 120;

async function all() {
  return (await ctx.storage.global.get(KEY)) || [];
}

async function keep(entries) {
  await ctx.storage.global.set(KEY, entries);
  if (list) list.refresh();
}

/** When it was copied: the time today, else the day and time. */
const copiedAt = (at) => {
  const when = new Date(at);
  const today = when.toDateString() === new Date().toDateString();
  return when.toLocaleString(folio.env.language, today
    ? { hour: "2-digit", minute: "2-digit" }
    : { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
};

const preview = (text) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > PREVIEW ? flat.slice(0, PREVIEW) + "…" : flat;
};

exports.activate = function (context) {
  ctx = context;
  list = folio.views.registerList("codecorelab.clipboard-history.panel", {
    emptyText: "%empty%",
    items: async function () {
      return (await all()).map((entry) => ({
        id: String(entry.at),
        label: preview(entry.text),
        detail: copiedAt(entry.at),
        command: { id: "codecorelab.clipboard-history.insert", args: [entry.at] },
        actions: [
          { label: t("copy"), command: "codecorelab.clipboard-history.copy", args: [entry.at] },
          { label: t("remove"), command: "codecorelab.clipboard-history.remove", args: [entry.at] },
          { label: t("clear"), command: "codecorelab.clipboard-history.clear" },
        ],
      }));
    },
  });
  folio.env.onDidCopy(async function ({ text }) {
    if (!text.trim() || text.length > MAX_LENGTH) return;
    const rest = (await all()).filter((entry) => entry.text !== text);
    await keep([{ text, at: Date.now() }, ...rest].slice(0, MAX_ENTRIES));
  });
  const find = async (at) => (await all()).find((entry) => entry.at === at);
  folio.commands.registerEditorCommand(
    "codecorelab.clipboard-history.insert",
    async function (editor, at) {
      const entry = await find(at);
      if (entry) await editor.insertText(entry.text);
    },
  );
  folio.commands.register("codecorelab.clipboard-history.copy", async function (at) {
    const entry = await find(at);
    if (entry) await folio.env.writeClipboard(entry.text);
  });
  folio.commands.register("codecorelab.clipboard-history.remove", async function (at) {
    await keep((await all()).filter((entry) => entry.at !== at));
  });
  folio.commands.register("codecorelab.clipboard-history.clear", async function () {
    await keep([]);
  });
};
