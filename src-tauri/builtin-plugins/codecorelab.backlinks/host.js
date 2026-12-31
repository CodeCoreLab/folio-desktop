// Two-way Links: for the document in front, the notes linking to it, the
// ones naming it without a link (right-click one to link it), and where it
// links to - in a list in the sidebar that Folio draws; [[ completion
// (complete.js); and the notes, sections and blocks ![[embeds]] show. What
// Folio knows of the folder (folio.metadata) says where links go.

/* global backlinkMentions, completeLinks, convertLinks, folderPaths, noteParts, linkStyle, textLines, markdownKeep */
const t = (key, ...args) => folio.l10n.t(key, ...args);
/** Unlinked mentions are looked for up to this many lines. */
const SEARCH_LIMIT = 300;

const stem = (path) =>
  path
    .split(/[\\/]/)
    .pop()
    .replace(/\.(md|markdown)$/i, "");
const short = (text) => (text.length > 200 ? text.slice(0, 199) + "…" : text);

/** The note a link the index found no file for goes to, as a click takes
 *  it - one to make, or one the index missed; null for a web address or a
 *  file that isn't a note. */
async function noteOf(link, from) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(link.target)) return null;
  // A standard link goes as written: encoded, and beside the note.
  const found = await folio.metadata.resolveNote(link.wiki === false ? link.target : "[[" + link.target + "]]", from);
  return found && found.kind === "note" ? found : null;
}

/** The lines of each file, read once a refresh. */
async function linesOf(path, cache) {
  if (!cache.has(path))
    cache.set(
      path,
      folio.files.readText(path).then(
        (text) => {
          const lines = text.split(/\r?\n/);
          // Front matter and code aren't prose: no mention is found there.
          lines.prose = markdownKeep.proseLines(text.replace(/\r\n/g, "\n"));
          return lines;
        },
        () => Object.assign([], { prose: [] }),
      ),
    );
  return cache.get(path);
}

let last = null;

/** The document in front; with a view in front (a graph, say), the last
 *  one that was, while it is still open. */
async function focusPath() {
  const path = await folio.editor.getPath();
  if (path) return (last = path);
  const open = (await folio.layout.tabs())
    .filter((tab) => tab.kind === "document" && tab.path)
    .map((tab) => tab.path);
  if (!open.includes(last)) last = open[0] || null;
  return last;
}

/** What links to `focus`, the lines naming it without a link, and where
 *  it links to. Lines count from 0, as the index does. */
async function gather(focus, doc) {
  const files = new Map();
  const linked = [];
  const linkedLines = new Set();
  for (const b of await folio.metadata.backlinks(focus)) {
    if (b.path === focus || linkedLines.has(b.path + ":" + b.line)) continue;
    linkedLines.add(b.path + ":" + b.line);
    const line = (await linesOf(b.path, files))[b.line] || b.text;
    linked.push({ path: b.path, line: b.line, text: line });
  }

  const full = await folio.metadata.get(focus);
  const names = backlinkMentions.namesOf(
    stem(focus),
    doc.title,
    full && full.frontmatter,
  );
  const unlinked = [];
  const seen = new Set();
  for (const name of names) {
    const found = await folio.metadata.search(name, { limit: SEARCH_LIMIT });
    for (const hit of found.hits) {
      // Search's `line` counts from 1, the index from 0; 1.7's `location` too.
      const line = hit.location ? hit.location.line : hit.line - 1;
      const key = hit.path + ":" + line;
      if (hit.path === focus || linkedLines.has(key) || seen.has(key)) continue;
      const lines = await linesOf(hit.path, files);
      const text = lines[line];
      if (text === undefined || !lines.prose[line] || backlinkMentions.findMention(text, name) < 0)
        continue;
      seen.add(key);
      unlinked.push({ path: hit.path, line: line, text: text, name: name });
    }
  }

  const outgoing = [];
  const out = new Set();
  for (const l of doc.links) {
    // A [[link]] to no note still shows, as the note a click would make.
    const found = l.resolved ? { path: l.resolved, exists: true } : await noteOf(l, focus);
    // In-page links ([[#Heading]], (#heading)) go to the note itself.
    if (!found || found.path === focus) continue;
    const key = found.path.toLowerCase();
    if (out.has(key)) continue;
    out.add(key);
    const resolved = found.exists ? found.path : null;
    outgoing.push({ name: stem(found.path), resolved: resolved, line: l.line, text: l.text, key: key });
  }
  return { linked: linked, unlinked: unlinked, outgoing: outgoing };
}

async function items() {
  if (!(await folio.files.root())) {
    list.setMessage(t("nofolder"));
    return [];
  }
  const focus = await focusPath();
  const docs = focus ? await folio.metadata.all() : [];
  const doc = docs.find((d) => d.path === focus);
  if (!doc) {
    list.setMessage(focus ? t("notInFolder") : t("nodoc"));
    return [];
  }
  list.setMessage("");
  const relOf = new Map(docs.map((d) => [d.path, d.rel]));
  const found = await gather(focus, doc);
  const at = (path, line, text) => ({ path: path, line: line, text: text.trim().slice(0, 60) });

  const linked = found.linked.map((b) => ({
    id: "in:" + b.path + ":" + b.line,
    label: short(b.text.trim()),
    detail: relOf.get(b.path),
    location: at(b.path, b.line, b.text),
  }));
  const unlinked = found.unlinked.map((m) => ({
    id: "named:" + m.path + ":" + m.line,
    label: short(m.text.trim()),
    detail: relOf.get(m.path),
    location: at(m.path, m.line, m.text),
    actions: [
      {
        label: t("link"),
        command: "codecorelab.backlinks.link",
        args: [
          { path: m.path, line: m.line, text: m.text, name: m.name, to: focus },
        ],
      },
    ],
  }));
  const outgoing = found.outgoing.map((l) => ({
    id: "out:" + l.key,
    label: l.name,
    description: l.resolved ? relOf.get(l.resolved) : undefined,
    icon: "file",
    badge: l.resolved ? undefined : { text: t("missing"), tone: "muted" },
    location: l.resolved ? { path: l.resolved } : at(focus, l.line, l.text),
  }));

  const section = (key, entries) =>
    entries.map((item) =>
      Object.assign(item, { group: t(key) + " · " + entries.length }),
    );
  return section("linked", linked).concat(
    section("unlinked", unlinked),
    section("outgoing", outgoing),
  );
}

/** Folio AI's tool: a document's backlinks, unlinked mentions and links,
 *  by paths in the folder and lines from 1. */
async function listBacklinks(input) {
  const root = await folio.files.root();
  if (!root) return { error: "No folder is open." };
  const rel = input.path ? folderPaths.clean(root, input.path, true) : null;
  const focus = rel ? folderPaths.abs(root, rel) : await focusPath();
  const docs = await folio.metadata.all();
  const doc = focus && docs.find((d) => d.path === focus || d.rel === rel);
  if (!doc) return { error: rel ? "No document " + rel + " in the folder." : "No document is open." };
  const relOf = new Map(docs.map((d) => [d.path, d.rel]));
  const found = await gather(doc.path, doc);
  const place = (e) => ({ path: relOf.get(e.path) || e.path, line: e.line + 1, text: e.text.trim() });
  return {
    document: doc.rel,
    linked: found.linked.map(place),
    unlinked: found.unlinked.map(place),
    outgoing: found.outgoing.map((l) => ({ name: l.name, path: l.resolved ? relOf.get(l.resolved) || null : null })),
  };
}

/** Links the mention on `line` of `path`, if the line still says it, as
 *  Folio writes links there. Every other line keeps its bytes and ending. */
async function link(mention) {
  const at = backlinkMentions.findMention(mention.text, mention.name);
  if (at < 0) return;
  const said = mention.text.slice(at, at + mention.name.length);
  const written = await linkStyle.linkTo(
    mention.to,
    mention.path,
    said === stem(mention.to) ? {} : { alias: said },
  );
  await folio.files.process(mention.path, function (text) {
    const rows = textLines.split(text);
    const row = rows[mention.line];
    // The file changed since it was listed: nothing is written; the list
    // is drawn again from what is there now.
    if (!row || row.text !== mention.text) return text;
    const linked = backlinkMentions.linkMention(row.text, mention.name, written);
    if (!linked) return text;
    row.text = linked;
    return textLines.join(rows);
  });
}

/** What ![[embeds]] of a note, a heading's section or a block show. */
async function provideEmbed(target) {
  let text;
  try {
    text = await folio.files.readText(target.path);
  } catch {
    return null;
  }
  if (target.block) {
    const found = noteParts.block(text, target.block);
    return found && { markdown: found.markdown, title: stem(target.path) };
  }
  if (target.heading) {
    const found = noteParts.section(text, target.heading);
    return found && { markdown: found.markdown, title: stem(target.path) + " › " + found.heading };
  }
  return { markdown: noteParts.body(text) };
}

/** New links in the open folder: standard or [[wiki]], kept in its
 *  .folio/settings.json, which Folio and every plugin read. */
async function chooseStyle() {
  const root = await folio.files.root();
  if (!root) return folio.ui.message(t("nofolder"));
  const now = (await linkStyle.current(root)) || "markdown";
  const mark = (style) => (style === now ? " ✓" : "");
  const picked = await folio.ui.pick(
    [
      { label: t("styleMarkdown") + mark("markdown"), value: "markdown" },
      { label: t("styleWiki") + mark("wiki"), value: "wiki" },
    ],
    { placeholder: t("styleAsk") },
  );
  if (!picked || picked === now) return;
  await folio.files.setConvention("linkStyle", picked);
  await folio.ui.notice(t(picked === "wiki" ? "styleIsWiki" : "styleIsMarkdown"));
}

/** Rewrites the links of the document in front, or of every note in the
 *  folder, the `to` way; says first how many it will change. */
async function convert(to) {
  const root = await folio.files.root();
  if (!root) return folio.ui.message(t("nofolder"));
  const active = await folio.editor.getPath().catch(() => null);
  const where = await folio.ui.pick(
    [
      ...(active ? [{ label: t("convertDocument"), value: "document" }] : []),
      { label: t("convertFolder"), value: "folder" },
    ],
    { placeholder: t(to === "wiki" ? "toWiki" : "toMarkdown") },
  );
  if (!where) return;
  const paths =
    where === "document"
      ? [active]
      : (await folio.metadata.all()).map((d) => d.path).filter((p) => /\.(md|markdown)$/i.test(p));
  const plans = await folio.ui.withProgress(t("convertReading"), async (report, signal) => {
    const out = [];
    for (let i = 0; i < paths.length && !signal.aborted; i++) {
      report({ fraction: i / paths.length, message: stem(paths[i]) });
      const text = await folio.files.readText(paths[i]).catch(() => null);
      if (text === null) continue;
      const plan = await convertLinks.plan(text, paths[i], to);
      if (plan.changes.length || plan.left) out.push({ path: paths[i], text, ...plan });
    }
    return signal.aborted ? null : out;
  });
  if (!plans) return;
  const changes = plans.reduce((n, p) => n + p.changes.length, 0);
  const left = plans.reduce((n, p) => n + p.left, 0);
  if (!changes) return folio.ui.message(t("convertNone"));
  const files = plans.filter((p) => p.changes.length).length;
  const ok = await folio.ui.confirm(t("convertConfirm", changes, files) + (left ? "\n\n" + t("convertLeft", left) : ""), {
    okLabel: t("convertOk"),
  });
  if (!ok) return;
  let changed = 0;
  for (const p of plans) {
    if (!p.changes.length) continue;
    // A note changed since it was read keeps what it has now.
    const out = await folio.files.process(p.path, (now) => (now === p.text ? convertLinks.apply(now, p.changes) : now));
    if (out !== p.text) changed++;
  }
  await folio.ui.notice(t("convertDone", changed));
}

let list = null;

exports.activate = function (ctx) {
  list = folio.views.registerList("codecorelab.backlinks.panel", {
    items: items,
    filterPlaceholder: "%filter%",
    emptyText: "%none%",
  });
  const refresh = () => list.refresh();
  ctx.subscriptions.push(
    list,
    folio.commands.register("codecorelab.backlinks.link", (mention) =>
      link(mention).finally(refresh),
    ),
    folio.metadata.onDidChange(refresh),
    folio.files.onDidChangeRoot(refresh),
    folio.editor.onDidChangeActive(refresh),
    // Only a change of the document shown matters, not a divider moving.
    folio.layout.onDidChangeLayout(async () => {
      const was = last;
      if ((await focusPath()) !== was) refresh();
    }),
    folio.ai.registerTool("list_backlinks", listBacklinks),
    folio.commands.register("codecorelab.backlinks.linkBlock", completeLinks.linkBlock),
    folio.views.registerEmbed("codecorelab.backlinks.embed", { provideEmbed: provideEmbed }),
    folio.commands.register("codecorelab.backlinks.linkStyle", chooseStyle),
    folio.commands.register("codecorelab.backlinks.toMarkdown", () => convert("markdown")),
    folio.commands.register("codecorelab.backlinks.toWiki", () => convert("wiki")),
  );
  for (const kind of ["notes", "headings", "blocks"])
    ctx.subscriptions.push(
      folio.editor.registerCompletion("codecorelab.backlinks." + kind, {
        provideCompletions: completeLinks[kind],
      }),
    );
};
