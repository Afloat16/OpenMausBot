import { afterEach, describe, expect, it, vi } from "vitest";

import { recordEvents } from "../testing/events.ts";
import { OpenAICompatDriver } from "./openai-compat.ts";
import { readResponsesStream } from "./openai-responses.ts";

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function fragmented(text: string, size: number, cancel = () => {}) {
  const bytes = new TextEncoder().encode(text);
  let at = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at === bytes.length) { controller.close(); return; }
      const end = Math.min(at + size, bytes.length);
      controller.enqueue(bytes.subarray(at, end));
      at = end;
    },
    cancel,
  });
}

function countLineScans() {
  const indexOf = String.prototype.indexOf;
  let scanned = 0;
  vi.spyOn(String.prototype, "indexOf").mockImplementation(function (this: string, needle: string, start?: number) {
    if (needle === "\n") scanned += Math.max(0, this.length - (start ?? 0));
    return indexOf.call(this, needle, start);
  });
  return () => scanned;
}

const responseEnd = (text = "Finished.") => ({
  type: "response.completed",
  response: { output: [{ type: "message", id: "msg_1", content: [{ type: "output_text", text }] }], usage: { input_tokens: 100, output_tokens: 2 } },
});
const responseEvent = (event: unknown) => `data: ${JSON.stringify(event)}\n\n`;
const handlers = () => ({
  reasoning: true, onBytes: vi.fn(), onDelta: vi.fn(),
  fail: (status: number, body: string) => new Error(`${status}: ${body}`),
});

describe("fragmented provider streams", () => {
  it("reads a long Responses event without rescanning earlier fragments", async () => {
    const text = responseEvent({ type: "response.created", response: { instructions: "x".repeat(512 * 1024) } }) + responseEvent(responseEnd());
    const scanned = countLineScans();
    const result = await readResponsesStream(fragmented(text, 1024), handlers());
    expect(result).toMatchObject({ text: "Finished.", usage: { input: 100, output: 2 }, finishReason: "stop" });
    expect(scanned()).toBeLessThanOrEqual(text.length * 2);
  });

  it.each([1, 3, 31, 8192])("keeps UTF-8, CRLF and completion boundaries with %i-byte fragments", async (size) => {
    const message = "你好 🐭 café";
    const text = [
      ": keepalive\r\nevent: response.output_text.delta\r\n",
      responseEvent({ type: "response.output_text.delta", item_id: "msg_1", delta: message }).replaceAll("\n", "\r\n"),
      responseEvent(responseEnd(message)).replaceAll("\n", "\r\n"),
      "data: ignored after completion\r\n\r\n",
    ].join("");
    const callbacks = handlers();
    const cancel = vi.fn();
    const result = await readResponsesStream(fragmented(text, size, cancel), callbacks);
    expect(result.text).toBe(message);
    expect(callbacks.onDelta.mock.calls).toEqual([[message, "assistant_text"]]);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("still rejects a Responses event whose newline never arrives", async () => {
    const text = responseEvent(responseEnd()).trimEnd();
    await expect(readResponsesStream(fragmented(text, 3), handlers())).rejects.toThrow("Stream ended before completion");
  });

  it("still treats a bare CR inside a Responses line as part of that line", async () => {
    const text = responseEvent(responseEnd()).replaceAll("\n", "\r");
    await expect(readResponsesStream(fragmented(text, 3), handlers())).rejects.toThrow("Stream ended before completion");
  });

  it("rejects a fragmented oversized Responses event and cancels its reader", async () => {
    const cancel = vi.fn();
    const text = `data: ${"x".repeat(16_000_000)}`;
    await expect(readResponsesStream(fragmented(text, 16_384, cancel), handlers())).rejects.toThrow("provider stream frame exceeded the size limit");
    expect(cancel).toHaveBeenCalledOnce();
  });

  it.each([true, false])("keeps a fragmented Chat Completion and its EOF policy (DONE: %s)", async (done) => {
    const content = "你好 🐭 café";
    const body = `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content, reasoning_details: [{ type: "reasoning.encrypted", data: "x".repeat(128 * 1024) }] }, finish_reason: "stop" }] })}\r\n\r\n`
      + (done ? "data: [DONE]\r\n\r\ndata: ignored\r\n\r\n" : 'data: {"usage":{"prompt_tokens":5,"completion_tokens":3}}');
    vi.stubGlobal("fetch", vi.fn(async (url: string | URL) => String(url).endsWith("/chat/completions")
      ? new Response(fragmented(body, 31), { headers: { "content-type": "text/event-stream" } })
      : new Response("", { status: 404 })));
    const instance = await OpenAICompatDriver.create({
      instanceId: "fragmented-chat", displayName: "Fragmented chat", enabled: true,
      config: OpenAICompatDriver.decodeConfig({ url: "https://chat.example.test/v1", apiKeyEnv: "FIXTURE_KEY", model: "fixture" }),
      environment: { FIXTURE_KEY: "fixture-key" },
    });
    const recorder = recordEvents(instance.adapter);
    try {
      const scanned = countLineScans();
      await instance.adapter.sendTurn({ threadId: "fragmented-thread", text: "Hello" });
      await recorder.until((event) => event.type === "turn.completed");
      expect(recorder.events.at(-1)).toMatchObject({ type: "turn.completed", ok: true });
      expect(recorder.events.filter((event) => event.type === "content.delta" && event.streamKind === "assistant_text").map((event) => event.type === "content.delta" ? event.delta : "").join("")).toBe(content);
      expect(scanned()).toBeLessThanOrEqual(body.length * 3);
    } finally {
      recorder.stop();
      await instance.dispose();
    }
  });
});
