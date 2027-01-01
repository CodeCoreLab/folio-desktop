// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { fs } from "../../platform/ipc-files";
import { closeViews, openView } from "../editor-view-kit";
import { formatCodeBlockAt } from "./format-code-block";

const messages = { needsLanguage: "needs a language" };

// The real notice host is never mounted here: showNotice only queues.
afterEach(async () => {
  vi.restoreAllMocks();
  await closeViews();
});

describe("formatCodeBlockAt", () => {
  it("replaces the block's text with what the formatter printed", async () => {
    const t = await openView('```json\n{"a":1}\n```\n', {
      enableCompletion: false,
    });
    t.caretAt('"a"', 1);
    const formatCode = vi
      .spyOn(fs, "formatCode")
      .mockResolvedValue('{\n  "a": 1\n}');
    expect(await formatCodeBlockAt(t.view, messages)).toBe(true);
    expect(formatCode).toHaveBeenCalledWith("json", '{"a":1}');
    expect(t.view.state.doc.textContent).toBe('{\n  "a": 1\n}');
  });

  it("leaves the block as it was when the formatter refuses", async () => {
    const t = await openView("```json\n{broken\n```\n", {
      enableCompletion: false,
    });
    t.caretAt("broken", 1);
    vi.spyOn(fs, "formatCode").mockRejectedValue(
      new Error("expected value at line 1 column 2"),
    );
    expect(await formatCodeBlockAt(t.view, messages)).toBe(true);
    expect(t.view.state.doc.textContent).toBe("{broken");
  });

  it("asks for a language before calling any formatter", async () => {
    const t = await openView("```\nx = 1\n```\n", { enableCompletion: false });
    t.caretAt("x = 1", 1);
    const formatCode = vi.spyOn(fs, "formatCode");
    expect(await formatCodeBlockAt(t.view, messages)).toBe(true);
    expect(formatCode).not.toHaveBeenCalled();
  });

  it("does nothing when the caret is not in a code block", async () => {
    const t = await openView("Some words here\n", {
      enableCompletion: false,
    });
    t.caretAt("words", 1);
    expect(await formatCodeBlockAt(t.view, messages)).toBe(false);
  });
});
