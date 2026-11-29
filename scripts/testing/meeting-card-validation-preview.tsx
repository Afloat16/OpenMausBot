// Validation-only preview of the production meeting cards; never part of the PR source.
import { createRoot } from "react-dom/client";
import { WidgetMessage } from "../../src/components/widget/WidgetMessage";
import { BotEditorStore, initialState, type Message } from "../../src/state/store";
import { setAnalyticsEnabled } from "../../src/lib/analytics";
import { loadLocale } from "../../src/lib/i18n";
import { setAdvancedMode } from "../../src/lib/interface-mode";
import { applySkin } from "../../src/lib/skins";
import { liveCard, notesCard } from "../../server/meetings/cards";
import type { MeetingRecord } from "../../server/meetings/manager";
import { parseWidgetInput } from "../../shared/widget";
import "../../src/styles.css";

setAnalyticsEnabled(false);
setAdvancedMode(false);
await loadLocale("pt-br");
document.documentElement.lang = "pt-BR";
const params = new URLSearchParams(location.search);
applySkin(params.get("skin") === "daylight" ? "daylight" : "midnight");
const record: MeetingRecord = {
  id: "meeting-fixture", botId: "notes-fixture", botName: "Notes", threadId: "thread-fixture",
  owner: "notes-fixture", platform: "jitsi", url: "https://meet.jit.si/FixtureOnly",
  createdAt: 1793273400000, joinedAt: 1793273400000, phase: "in_meeting",
  others: 2, attendees: ["Marina", "Bruno"], lines: 1, seq: 4, speech: "eleven", questions: 3,
};
const root = params.get("state") === "notes"
  ? notesCard(record, {
    title: "Revisão semanal", summary: "Concluímos a revisão dos resultados.",
    decisions: ["Publicar a atualização na sexta-feira."],
    actions: [{ owner: "Marina", item: "Preparar o resumo." }],
    questions: ["Qual será a próxima prioridade?"],
  }, 12, "29/11/2026")
  : liveCard(record, 12);
const parsed = parseWidgetInput(root);
if (!parsed.ok) throw new Error(parsed.error);
const message: Message & { serverCard: true } = {
  id: "meeting-card-fixture", role: "bot", kind: "widget", at: 1793273400000,
  widget: { v: 1, root: parsed.value }, serverCard: true,
};
const value = {
  state: initialState, dispatch: () => {}, flushBotPatches: async () => null,
  refreshInstances: async () => {}, refreshModels: async () => {},
};
createRoot(document.getElementById("root")!).render(
  <BotEditorStore value={value}>
    <main className="min-h-screen bg-app p-4 text-ink sm:p-8">
      <div id="meeting-card" className="mx-auto max-w-[440px]">
        <WidgetMessage botId="notes-fixture" threadId="thread-fixture" message={message} />
      </div>
    </main>
  </BotEditorStore>,
);
