// Tags: every #tag in the open folder, with how many notes use it; open one
// for its notes. Right-click to rename a tag everywhere - to a name another
// tag has, and the two become one.

/* global tagEdit */
const t = (key, ...args) => folio.l10n.t(key, ...args);

let list = null;

// Tags match in any letter case, as the app counts them: #Draft is #draft.
const same = (a, b) => a.toLowerCase() === b.toLowerCase();
const within = (name, tag) => same(name, tag) || name.toLowerCase().startsWith(tag.toLowerCase() + "/");

/** A tag's node: nested tags (#project/alpha) are a tree, as in Obsidian. */
function tagNode(tag, count, nested) {
  return {
    id: "tag:" + tag,
    label: "#" + (tag.includes("/") ? tag.slice(tag.lastIndexOf("/") + 1) : tag),
    description: String(count),
    detail: tag.includes("/") ? "#" + tag : undefined,
    icon: "tag",
    children: true,
    data: { tag, nested },
    actions: [{ label: t("rename"), command: "codecorelab.tags.rename", args: [tag] }],
  };
}

/** The tags one level under `prefix` ("" for the top), each counting the
 *  notes of its sub-tags too. */
function level(tags, prefix) {
  const nodes = new Map();
  for (const { tag, count } of tags) {
    if (prefix && (same(tag, prefix) || !within(tag, prefix))) continue;
    const rest = prefix ? tag.slice(prefix.length + 1) : tag;
    const name = (prefix ? prefix + "/" : "") + rest.split("/")[0];
    const key = name.toLowerCase();
    const node = nodes.get(key) || { name, count: 0, nested: false };
    node.count += count;
    node.nested = node.nested || rest.includes("/");
    nodes.set(key, node);
  }
  return [...nodes.values()]
    .sort((a, b) => b.count - a.count || folio.text.compareNames(a.name, b.name))
    .map((n) => tagNode(n.name, n.count, n.nested));
}

async function items(parent) {
  if (!(await folio.files.root())) {
    list.setMessage(t("nofolder"));
    return [];
  }
  list.setMessage("");
  const tags = await folio.metadata.tags();
  if (!parent) return level(tags, "");
  const { tag, nested } = parent.data;
  const docs = (await folio.metadata.all())
    .filter((d) => d.tags.some((name) => same(name, tag)))
    .map((d) => ({
      id: "note:" + tag + ":" + d.path,
      label: d.title,
      detail: d.rel,
      icon: "file",
      location: { path: d.path },
    }));
  return (nested ? level(tags, tag) : []).concat(docs);
}

/** Renames `from` and the tags nested in it in every note that has them. */
async function rename(from) {
  const typed = await folio.ui.input({ prompt: t("renameTitle", "#" + from), value: from });
  const to = typed && typed.trim().replace(/^#/, "");
  if (!to || to === from) return;
  if (!tagEdit.validTag(to)) {
    folio.ui.notice(t("invalid"), { tone: "warning" });
    return;
  }
  const docs = (await folio.metadata.all()).filter((d) =>
    d.tags.some((name) => within(name, from)),
  );
  for (const doc of docs)
    await folio.files.process(doc.path, (text) => tagEdit.renameTag(text, from, to));
  folio.ui.notice(t(docs.length === 1 ? "renamedOne" : "renamed", "#" + from, "#" + to, docs.length));
}

// Folio AI's tools.
async function listTags() {
  if (!(await folio.files.root())) return { error: "No folder is open." };
  const tags = await folio.metadata.tags();
  return { tags: tags.sort((a, b) => b.count - a.count || folio.text.compareNames(a.tag, b.tag)) };
}

async function notesWithTag(input) {
  if (!(await folio.files.root())) return { error: "No folder is open." };
  const tag = String(input.tag || "").trim().replace(/^#/, "");
  // Nested tags count for their parent: #project/alpha is a #project note.
  const has = (d) => d.tags.some((name) => within(name, tag));
  const docs = (await folio.metadata.all()).filter(has);
  return { tag: tag, notes: docs.map((d) => ({ title: d.title, path: d.rel, tags: d.tags })) };
}

exports.activate = function (ctx) {
  list = folio.views.registerList("codecorelab.tags.panel", {
    items,
    filterPlaceholder: "%filter%",
    emptyText: "%none%",
  });
  const refresh = () => list.refresh();
  ctx.subscriptions.push(
    list,
    folio.commands.register("codecorelab.tags.rename", (tag) => rename(tag).finally(refresh)),
    folio.metadata.onDidChange(refresh),
    folio.files.onDidChangeRoot(refresh),
    folio.ai.registerTool("list_tags", listTags),
    folio.ai.registerTool("notes_with_tag", notesWithTag),
  );
};
