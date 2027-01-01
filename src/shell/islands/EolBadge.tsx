import { fill } from "../../platform/i18n/fill";
import type { Strings } from "../../platform/i18n/strings";
import type { TabDisk } from "../../editor/document/tab-disk";
import { eolOf } from "../../editor/document/tab-disk";
import type { LineEnding } from "../../editor/document/file-format";
import { useMenuButton } from "../../ui/controls/useMenuButton";

/** Each line ending's name as editors print it. */
const NAMES: Record<LineEnding, string> = {
  lf: "LF",
  crlf: "CRLF",
  cr: "CR",
};

/** The order the menu offers them in: Unix, Windows, then old Mac. */
const EOLS: LineEnding[] = ["lf", "crlf", "cr"];

/** A file's line endings, beside the count; pressed, the three choices -
 *  the next save writes the file the chosen way, and until then the tab
 *  is unsaved. */
export function EolBadge({
  disk,
  onChoose,
  t,
}: {
  disk: TabDisk | null;
  onChoose: (eol: LineEnding) => void;
  t: Strings;
}) {
  const current = eolOf(disk);
  const { button, menu } = useMenuButton(
    () => [
      ...EOLS.map((eol) => ({
        label: NAMES[eol],
        checked: eol === current,
        onSelect: () => onChoose(eol),
      })),
      { label: t.eolSwitchNote, disabled: true, onSelect: () => {} },
    ],
    {
      title: fill(t.eolBadgeTitle, { eol: NAMES[current] }),
      alignEnd: true,
    },
  );
  if (!disk) return null;
  return (
    <>
      <button type="button" className="eol-badge" {...button}>
        {NAMES[current]}
      </button>
      {menu}
    </>
  );
}
