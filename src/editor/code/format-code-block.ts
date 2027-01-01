import { closeHistory } from "@milkdown/kit/prose/history";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { fs } from "../../platform/ipc-files";
import { errorText } from "../../platform/utils/error-text";
import { showNotice } from "../../ui/controls/notices";

/** The code block the selection is in, and the position before it. */
function codeBlockAt(
  view: EditorView,
): { node: ProseNode; pos: number } | null {
  const { $from } = view.state.selection;
  const node = $from.parent;
  if (node.type.name !== "code_block") return null;
  return { node, pos: $from.before() };
}

/** Replaces the block's text, one undo step, the caret kept in it. */
function replaceText(
  view: EditorView,
  pos: number,
  node: ProseNode,
  text: string,
): void {
  const { state } = view;
  const from = pos + 1;
  const to = pos + node.nodeSize - 1;
  const tr = closeHistory(state.tr);
  if (text.length) tr.replaceWith(from, to, state.schema.text(text));
  else tr.delete(from, to);
  const caret = Math.min(state.selection.from, from + text.length);
  tr.setSelection(TextSelection.create(tr.doc, Math.max(from, caret)));
  view.dispatch(tr.scrollIntoView());
}

/** Formats the code block the selection is in, through the formatter its
 *  language has (`files::format`): JSON here, else prettier, ruff,
 *  rustfmt, gofmt, clang-format or black when installed. The formatter's
 *  message is shown when it refused. Returns false when the selection
 *  isn't in a code block. */
export async function formatCodeBlockAt(
  view: EditorView,
  messages: { needsLanguage: string },
): Promise<boolean> {
  const found = codeBlockAt(view);
  if (!found) return false;
  const { node, pos } = found;
  const language = ((node.attrs.language as string) ?? "").trim();
  if (!language) {
    showNotice(messages.needsLanguage, { tone: "warning" });
    return true;
  }
  let formatted: string;
  try {
    formatted = await fs.formatCode(language, node.textContent);
  } catch (err) {
    showNotice(errorText(err), { tone: "error" });
    return true;
  }
  // The block may have gone while the formatter ran: only its text is
  // replaced, and only when it is still the block that was asked about.
  const still = view.state.doc.nodeAt(pos);
  if (!still || still.type.name !== "code_block") return true;
  if (still.textContent !== formatted) replaceText(view, pos, still, formatted);
  return true;
}
