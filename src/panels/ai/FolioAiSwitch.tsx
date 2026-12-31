import { externalAgent } from "../plugins/contributions/agents";
import { fill } from "../../platform/i18n/fill";
import { useEffect, useState, type MouseEvent } from "react";
import { createPortal } from "react-dom";
import { layerRoot } from "../../ui/tokens/layers";
import { hasFolioAi } from "../../platform/capabilities";
import { useSettings } from "../../platform/prefs/SettingsContext";
import { announce } from "../../ui/controls/announce";
import { AssistantIcon } from "../../ui/controls/icons";
import { Tooltip } from "../../ui/controls/Tooltip";
import { Presence } from "../../ui/motion/usePresence";
import {
  ContextMenu,
  type ContextMenuItem,
} from "../../ui/controls/ContextMenu";
import "./folio-ai-switch.css";
import { FOLIO_AI_PAUSE_MS } from "../../platform/utils/timing";

/** Folio AI's master switch and the ways to flip it. Turning it on or off
 *  clears a pause. `toggle` announces the new state, since nothing under the
 *  focus changes when the menu or shortcut flips it. */
export function useFolioAi() {
  const { t, settings, setSettings } = useSettings();
  const on = settings.folioAi;
  const set = (next: boolean) =>
    setSettings({ folioAi: next, folioAiResumeAt: null });
  return {
    on,
    resumeAt: on ? null : settings.folioAiResumeAt,
    set,
    pause: () => {
      setSettings({
        folioAi: false,
        folioAiResumeAt: Date.now() + FOLIO_AI_PAUSE_MS,
      });
      announce(t.announceFolioAiOff);
    },
    toggle: () => {
      set(!on);
      announce(on ? t.announceFolioAiOff : t.announceFolioAiOn);
    },
  };
}

/** Ends a pause when its time comes, including one that ran out while Folio
 *  was closed. Mounted once, in the main window. */
export function useFolioAiResume() {
  const { settings, setSettings } = useSettings();
  const { folioAi, folioAiResumeAt } = settings;
  useEffect(() => {
    if (folioAi || folioAiResumeAt === null) return;
    const resume = () =>
      setSettings({ folioAi: true, folioAiResumeAt: null });
    const wait = folioAiResumeAt - Date.now();
    if (wait <= 0) {
      resume();
      return;
    }
    // A timer longer than 2^31 ms fires at once; a pause is an hour.
    const timer = window.setTimeout(resume, Math.min(wait, 2 ** 31 - 1));
    return () => window.clearTimeout(timer);
  }, [folioAi, folioAiResumeAt, setSettings]);
}

/**
 * Folio AI's button in the window bar: opens the AI panel, struck through
 * while off. Right-click pauses or turns it off; while off, a click offers to
 * turn it back on.
 */
export function FolioAiButton({
  className,
  panelOpen,
  showPanel,
  shortcut,
  onTogglePanel,
}: {
  className: string;
  panelOpen: boolean;
  /** The AI panel can be opened: chat is on, or the tour needs it. */
  showPanel: boolean;
  /** The AI panel's shortcut as stored, shown in the tooltip. */
  shortcut: string;
  onTogglePanel: () => void;
}) {
  const { t, settings, setSettings } = useSettings();
  const ai = useFolioAi();
  // Claude Code or Codex answering: theirs is the button that shows it.
  const agentInUse = !!externalAgent(settings.chatAgent);
  const pressed = ai.on && panelOpen && !agentInUse;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  // On with chat turned off there is nothing to open; the switch is in Settings.
  // Where Folio AI isn't offered, there is nothing to turn on either.
  if (!hasFolioAi || (ai.on && !showPanel)) return null;

  const openMenu = (e: MouseEvent<HTMLButtonElement>, atPointer: boolean) => {
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    setMenu(
      atPointer
        ? { x: e.clientX, y: e.clientY }
        : { x: box.left, y: box.bottom + 2 },
    );
  };
  const until = ai.resumeAt
    ? new Date(ai.resumeAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      })
    : null;
  const tip = ai.on
    ? `${t.agentPanelTitle} · ${t.folioAiMenuHint}`
    : until
      ? fill(t.folioAiPausedTooltip, { time: until })
      : t.folioAiOffTooltip;
  const items: (ContextMenuItem | "separator")[] = ai.on
    ? [
        // The panel has no close button of its own on the desktop: this
        // button opens and closes it, and its menu says so too.
        ...(panelOpen
          ? [
              { label: t.folioAiClosePanel, onSelect: onTogglePanel },
              "separator" as const,
            ]
          : []),
        { label: t.folioAiPause, onSelect: ai.pause },
        { label: t.folioAiTurnOff, onSelect: () => ai.toggle() },
      ]
    : [{ label: t.folioAiTurnOn, onSelect: () => ai.toggle() }];

  return (
    <>
      <Tooltip text={tip} keys={ai.on ? shortcut : undefined}>
        <button
          type="button"
          className={`${className}${pressed ? " window-bar-toggle-on" : ""}${ai.on ? "" : " folio-ai-button-off"}`}
          aria-pressed={ai.on ? pressed : undefined}
          aria-label={ai.on ? t.agentPanelTitle : t.folioAiOff}
          aria-haspopup="menu"
          onClick={(e) => {
            if (!ai.on) return openMenu(e, false);
            // From an agent back to Folio AI, the AI staying open.
            if (agentInUse) {
              setSettings({ chatAgent: "" });
              if (!panelOpen) onTogglePanel();
            } else onTogglePanel();
          }}
          onContextMenu={(e) => openMenu(e, e.button === 2)}
        >
          <AssistantIcon off={!ai.on} />
        </button>
      </Tooltip>
      {/* On <body>: the bar's status group takes no pointer events. */}
      {createPortal(
        <Presence show={menu !== null}>
          {menu && (
            <ContextMenu
              x={menu.x}
              y={menu.y}
              title={t.agentPanelTitle}
              items={items}
              onClose={() => setMenu(null)}
            />
          )}
        </Presence>,
        layerRoot("menu"),
      )}
    </>
  );
}

/** What an AI surface shows in its place while Folio AI is off: that it
 *  is off, and the way to turn it back on. */
export function FolioAiOffNote({ className }: { className?: string }) {
  const { t } = useSettings();
  const { set } = useFolioAi();
  return (
    <div className={className ? `folio-ai-off ${className}` : "folio-ai-off"}>
      <p>{t.folioAiOff}</p>
      <button
        type="button"
        className="tx-button text-button"
        onClick={() => set(true)}
      >
        {t.folioAiTurnOn}
      </button>
    </div>
  );
}
