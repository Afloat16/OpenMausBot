import { afterEach, expect, it, vi } from "vitest";
import * as memory from "./memory-store.ts";
import { reachThreads } from "./thread-notes.ts";
import { ensureWorkspace } from "./workspace.ts";

afterEach(() => vi.restoreAllMocks());

let sequence = 0;
function fixture() {
  const botId = `thread-list-reads-${process.pid}-${sequence++}`;
  ensureWorkspace(botId, "en");
  const threads = Array.from({ length: 96 }, (_, i) => ({
    threadId: `t${i}`, title: `Matter ${i}`, updatedAt: Math.floor(i / 2),
  }));
  for (const thread of threads) memory.writeMemoryDoc(botId, memory.threadNotesPath(thread.threadId), `Notes for ${thread.title}`);
  return { botId, current: "here", threads: [...threads, { threadId: "here", title: "Current", updatedAt: 1000 }], messages: () => [] };
}

it("reads notes only for the visible page when listing recent conversations", () => {
  const input = fixture();
  const reads = vi.spyOn(memory, "readMemoryDoc");
  for (const query of [undefined, "  ", "---"]) {
    reads.mockClear();
    const result = reachThreads({ ...input, query, limit: 4 });
    expect(result).toEqual({
      total: 96,
      threads: [94, 95, 92, 93].map(i => ({ threadId: `t${i}`, title: `Matter ${i}`, updatedAt: Math.floor(i / 2), notes: `Notes for Matter ${i}` })),
    });
    expect(reads.mock.calls.map(([, path]) => path)).toEqual([94, 95, 92, 93].map(i => memory.threadNotesPath(`t${i}`)));
  }
});

it("keeps the result cap, created-time fallback and memory-off reads", () => {
  const input = fixture();
  input.threads.unshift({ threadId: "new", title: "New matter", updatedAt: 200 });
  memory.writeMemoryDoc(input.botId, memory.threadNotesPath("new"), "Latest details");
  const reads = vi.spyOn(memory, "readMemoryDoc");
  const result = reachThreads({ ...input, threads: [{ threadId: "created", createdAt: 300 }, ...input.threads], limit: 100 });
  expect(result).toMatchObject({ total: 98, threads: [
    { threadId: "created", updatedAt: 300, notes: "" },
    { threadId: "new", updatedAt: 200, notes: "Latest details" },
    ...[94, 95, 92, 93, 90, 91, 88, 89, 86, 87, 84, 85, 82, 83, 80, 81, 78, 79, 76, 77, 74, 75, 72].map(i => ({ threadId: `t${i}` })),
  ] });
  expect(reads).toHaveBeenCalledTimes(25);
  reads.mockClear();
  expect(reachThreads({ ...input, limit: 0, notes: false })).toMatchObject({ total: 97, threads: [{ threadId: "new", notes: "" }] });
  expect(reads).not.toHaveBeenCalled();
});

it("still searches older notes and ranks title matches ahead of newer note matches", () => {
  const input = fixture();
  memory.writeMemoryDoc(input.botId, memory.threadNotesPath("t95"), "Needle in a recent note");
  memory.writeMemoryDoc(input.botId, memory.threadNotesPath("t2"), "Needle in an older note");
  input.threads[0]!.title = "Needle in title";
  const result = reachThreads({ ...input, query: "needle", limit: 3 });
  expect(result).toMatchObject({ total: 3, threads: [{ threadId: "t0" }, { threadId: "t95" }, { threadId: "t2" }] });
});
