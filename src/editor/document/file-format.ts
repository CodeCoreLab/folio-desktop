// A file's line endings and BOM, kept through an edit: the editor works in
// "\n", and a file is written back the way it is on disk.

/** How a file ends its lines: Unix's "\n", Windows' "\r\n" or the old
 *  Mac's "\r". */
export type LineEnding = "lf" | "crlf" | "cr";

interface FileFormat {
  eol: LineEnding;
  bom: boolean;
}

const BOM = "\uFEFF";

/** Each ending as it is written. */
export const LINE_BREAKS: Record<LineEnding, string> = {
  lf: "\n",
  crlf: "\r\n",
  cr: "\r",
};

/** How `raw` (a file's text as read) ends its lines and whether it opens
 *  with a BOM. Mixed endings count by majority; a file with no line break
 *  at all is "\n". */
export function detectFormat(raw: string): FileFormat {
  const crlf = raw.match(/\r\n/g)?.length ?? 0;
  const cr = (raw.match(/\r/g)?.length ?? 0) - crlf;
  const lf = (raw.match(/\n/g)?.length ?? 0) - crlf;
  const eol: LineEnding =
    crlf > lf && crlf > cr ? "crlf" : cr > lf && cr > crlf ? "cr" : "lf";
  return { eol, bom: raw.startsWith(BOM) };
}

/** A file's text as the editor wants it: no BOM, "\n" line breaks. */
export function toEditorText(raw: string): string {
  const text = raw.startsWith(BOM) ? raw.slice(1) : raw;
  return text.includes("\r") ? text.replace(/\r\n?/g, "\n") : text;
}

/** The editor's text as the file should hold it. */
export function toFileText(text: string, format: FileFormat): string {
  const lines =
    format.eol === "lf"
      ? text
      : text.replace(/\r?\n/g, LINE_BREAKS[format.eol]);
  return format.bom ? BOM + lines : lines;
}
