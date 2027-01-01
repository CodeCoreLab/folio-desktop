import { describe, expect, it } from "vitest";
import { detectFormat, toEditorText, toFileText } from "./file-format";

describe("file format", () => {
  it("reads a Windows file as \\n and writes it back as CRLF", () => {
    const raw = "# T\r\n\r\nline\r\n";
    const format = detectFormat(raw);
    expect(format).toEqual({ eol: "crlf", bom: false });
    const text = toEditorText(raw);
    expect(text).toBe("# T\n\nline\n");
    expect(toFileText(text + "more\n", format)).toBe(
      "# T\r\n\r\nline\r\nmore\r\n",
    );
  });

  it("keeps a byte-order mark", () => {
    const raw = "﻿# T\n";
    const format = detectFormat(raw);
    expect(format).toEqual({ eol: "lf", bom: true });
    expect(toEditorText(raw)).toBe("# T\n");
    expect(toFileText("# T\n", format)).toBe("﻿# T\n");
  });

  it("decides mixed endings by majority, and \\n without any", () => {
    expect(detectFormat("a\r\nb\r\nc\n").eol).toBe("crlf");
    expect(detectFormat("a\nb\nc\r\n").eol).toBe("lf");
    expect(detectFormat("one line").eol).toBe("lf");
  });

  it("leaves a plain file byte for byte", () => {
    const raw = "# T\n\ntext\n";
    expect(toEditorText(raw)).toBe(raw);
    expect(toFileText(raw, detectFormat(raw))).toBe(raw);
  });

  it("reads an old Mac file as \\n and writes it back as CR", () => {
    const raw = "a\rb\r";
    const format = detectFormat(raw);
    expect(format).toEqual({ eol: "cr", bom: false });
    expect(toEditorText(raw)).toBe("a\nb\n");
    expect(toFileText("a\nb\n", format)).toBe("a\rb\r");
  });

  it("turns a lone \\r (old Mac) into a line break", () => {
    expect(toEditorText("a\rb")).toBe("a\nb");
  });
});
