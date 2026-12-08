import { mkdirSync, rmSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { DATA_DIR } from "./config.ts";
import { closeMessageDb, closeMessageSearch, insertMessage, searchMessages, searchMessagesAsync } from "./message-db.ts";

beforeEach(async () => {
  await closeMessageSearch();
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
  mkdirSync(DATA_DIR, { recursive: true });
});
afterEach(async () => { await closeMessageSearch(); closeMessageDb(); });

describe("canonically equivalent message search", () => {
  it.each([
    ["Café", "Cafe\u0301"],
    ["가각", "\u1100\u1161\u1100\u1161\u11a8"],
    ["q\u0300\u0315", "q\u0315\u0300"],
  ])("finds both spellings of %s in messages and tool names", async (composed, decomposed) => {
    for (const [index, stored] of [composed, decomposed].entries()) {
      insertMessage("text", { id: `text-${index}`, at: index, role: "user", kind: "text", text: `Discuss ${stored} today` });
      insertMessage("tools", { id: `tool-${index}`, at: index + 2, role: "bot", kind: "activity", tool: { name: `Read ${stored}`, ok: true } });
    }
    for (const query of [composed, decomposed]) {
      const hits = searchMessages(query);
      expect(hits.map((hit) => hit.messageId)).toEqual(["tool-1", "tool-0", "text-1", "text-0"]);
      expect(hits.map((hit) => hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength)))
        .toEqual([decomposed, composed, decomposed, composed]);
      expect(await searchMessagesAsync(query)).toEqual(hits);
      expect(searchMessages(query, 1, "text").map((hit) => hit.messageId)).toEqual(["text-1"]);
    }
  });

  it("maps highlights past case expansions, compositions and decompositions without changing the snippet", async () => {
    const text = "İ \u0344 prefix Cafe\u0301 👩‍💻 after";
    insertMessage("text", { id: "m", at: 1, role: "user", kind: "text", text });
    for (const [query, match] of [["Café", "Cafe\u0301"], ["prefix", "prefix"], ["👩", "👩"], ["after", "after"]]) {
      const hits = await searchMessagesAsync(query!);
      expect(hits).toHaveLength(1);
      const hit = hits[0]!;
      expect(hit.snippet).toBe(text);
      expect(hit.snippet.slice(hit.matchStart, hit.matchStart + hit.matchLength)).toBe(match);
    }
  });

  it.each(["\u0300", "\u0300\u0300"])("locates reordered combining marks %s in the original text", async (marks) => {
    const text = `q\u0315${marks} follows`;
    insertMessage("text", { id: "m", at: 1, role: "user", kind: "text", text });
    const [hit] = await searchMessagesAsync(marks);
    expect(hit!.snippet).toBe(text);
    expect(hit!.matchStart).toBe(2);
    expect(hit!.snippet.slice(hit!.matchStart, hit!.matchStart + hit!.matchLength)).toBe(marks);
  });

  it("keeps accents and compatibility characters distinct, with literal wildcard matching", async () => {
    insertMessage("text", { id: "m", at: 1, role: "user", kind: "text", text: "CAFE\u0301 10%_\\ Ａ" });
    insertMessage("fullwidth", { id: "wide", at: 2, role: "user", kind: "text", text: "Ａ" });
    expect((await searchMessagesAsync("café 10%_\\")).map((hit) => hit.messageId)).toEqual(["m"]);
    expect(await searchMessagesAsync("cafe", 40, "text")).toEqual([]);
    expect(await searchMessagesAsync("café 100xx", 40, "text")).toEqual([]);
    expect(await searchMessagesAsync("A", 40, "fullwidth")).toEqual([]);
  });
});
