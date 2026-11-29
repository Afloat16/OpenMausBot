// Validation-only: native Vite configuration, WidgetMessage, theme tokens and headless Chrome.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mountPreview } from "./testing/preview-fixture.ts";
import { openHeadlessChrome } from "./testing/headless-chrome.ts";
import { shotPlan } from "./shots.ts";
import { removeTempDir } from "../server/testing/cleanup.ts";

const stage = process.argv[2];
assert(stage === "before" || stage === "after");
const out = process.argv[3] ?? "meeting-card-shots";
mkdirSync(out, { recursive: true });
const calls: string[] = [];
const backend = createServer((req, res) => {
  calls.push(req.url ?? "");
  res.writeHead(503).end("This card preview has no application backend.");
});
await new Promise<void>((done) => backend.listen(0, "127.0.0.1", done));
const address = backend.address();
assert(address && typeof address !== "string");
const preview = await mountPreview({ info: { url: `http://127.0.0.1:${address.port}` } }, {
  entry: "/scripts/testing/meeting-card-validation-preview.tsx",
  route: "/__meeting-cards.html", title: "Meeting card validation", logLevel: "warn",
});
const profile = mkdtempSync(join(tmpdir(), "omb-meeting-card-shots-"));
const page = await openHeadlessChrome(profile);
const evidence: object[] = [];
const expected = {
  before: {
    live: ["Meeting notes", "In the meeting · others here: 2 · 12 min", "Questions answered in the chat: 3", "Leave meeting"],
    notes: ["Summary", "Decisions", "Action items", "Open questions", "Attendees", "The full transcript is attached below."],
  },
  after: {
    live: ["Notas da reunião", "Na reunião · outras pessoas: 2 · 12 min", "Perguntas respondidas no chat: 3", "Sair da reunião"],
    notes: ["Resumo", "Decisões", "Tarefas", "Perguntas em aberto", "Participantes", "A transcrição completa está anexada abaixo."],
  },
};
try {
  for (const state of ["live", "notes"] as const) {
    const options = { path: `/__meeting-cards.html?state=${state}`, name: `${stage}-${state}`, url: preview.previewUrl, out, wait: "#meeting-card > *" };
    for (const shot of shotPlan(options)) {
      await page.send("Emulation.setDeviceMetricsOverride", { width: shot.width, height: shot.height, deviceScaleFactor: 2, mobile: shot.mobile });
      await page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: shot.scheme }] });
      await page.evaluate("globalThis.meetingPreviousPage = true");
      const went = await page.send("Page.navigate", { url: shot.url });
      if (went.errorText) throw new Error(went.errorText);
      await page.until("!globalThis.meetingPreviousPage && document.readyState === 'complete' && document.querySelector('#meeting-card > *')", 60_000);
      await page.evaluate("document.fonts.ready.then(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))");
      assert.equal(await page.evaluate("document.documentElement.dataset.skin"), shot.skin);
      assert.equal(await page.evaluate("document.documentElement.lang"), "pt-BR");
      const words: string = await page.evaluate("document.querySelector('#meeting-card').innerText");
      for (const wanted of expected[stage][state]) assert(words.includes(wanted), `${shot.file} did not render ${wanted}: ${words}`);
      if (state === "notes") {
        for (const wanted of ["Revisão semanal", "Concluímos a revisão dos resultados.", "Marina", "Bruno", "Qual será a próxima prioridade?"]) assert(words.includes(wanted));
      }
      const bounds = await page.evaluate("(() => { const e=document.querySelector('#meeting-card'); const r=e.getBoundingClientRect(); return {left:r.left,right:r.right,bottom:r.bottom,scroll:e.scrollWidth,client:e.clientWidth}; })()");
      assert(bounds.left >= 0 && bounds.right <= shot.width + 1 && bounds.bottom <= shot.height, JSON.stringify(bounds));
      assert(bounds.scroll <= bounds.client + 1);
      writeFileSync(shot.file, await page.capture());
      if (state === "live") {
        await page.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
        await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
        assert.equal(await page.evaluate("document.activeElement?.textContent?.trim()"), expected[stage].live[3]);
        assert.equal(await page.evaluate("document.activeElement?.matches(':focus-visible')"), true);
      }
      evidence.push({ file: shot.file, state, skin: shot.skin, width: shot.width, height: shot.height, words, bounds });
      console.log(shot.file);
    }
  }
  assert.deepEqual(calls, [], "The isolated card gallery must not contact an application backend.");
  writeFileSync(join(out, `${stage}-evidence.json`), JSON.stringify({ stage, source: "44a29e90bdb270b35769fd1ddbc15a6f50040931", locale: "pt-br", mode: "simple", screenshots: evidence, backendCalls: calls }, null, 2));
} finally {
  await page.send("Browser.close").catch(() => undefined);
  await page.exited(5_000);
  page.close();
  await preview.close();
  await new Promise<void>((done) => backend.close(() => done()));
  await removeTempDir(profile);
}
