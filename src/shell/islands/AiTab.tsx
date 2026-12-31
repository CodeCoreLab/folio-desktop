import { useEffect, useRef } from "react";
import { AgentIslandTools } from "./AgentTabs";
import { newConversation } from "./ai-tabs";
import { FolioAiOffNote } from "../../panels/ai/FolioAiSwitch";
import {
  WindowConversation,
  windowConversation,
} from "../../panels/ai/chat/panel/window-conversation";
import { useSettings } from "../../platform/prefs/SettingsContext";
import "./ai-tab.css";

/**
 * An AI conversation's tab: its conversation, drawn from the window's own
 * model of it, History at its corner, and its menu on its paper. With
 * Folio AI off, it says so.
 */
export function AiTab({ conversation }: { conversation: string }) {
  const { settings, t } = useSettings();
  const on = settings.folioAi;
  const newSlot = useRef<(() => void) | null>(null);
  // Nothing draws the conversations while off: what runs stops here.
  useEffect(() => {
    if (!on) windowConversation.peek()?.stopConversations();
  }, [on]);
  if (!on) return <FolioAiOffNote className="agent-panel-placeholder" />;
  return (
    <div className="ai-tab">
      <div className="agent-panel-mount">
        <WindowConversation conversation={conversation} newSlot={newSlot} />
      </div>
      <AgentIslandTools
        t={t}
        onNew={() => newConversation(conversation, () => newSlot.current?.())}
      />
    </div>
  );
}
