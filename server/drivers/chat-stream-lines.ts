import { ChatProtocolError } from "./openai-chat-protocol.ts";

export class ChatStreamLines {
  private parts: string[] = [];
  private fragments: string[] = [];
  private pendingChars = 0;
  private readonly maxChars: number;

  constructor(maxChars: number) {
    this.maxChars = maxChars;
  }

  push(chunk: string, onLine: (line: string) => boolean): boolean {
    if (this.pendingChars + chunk.length > this.maxChars) throw new ChatProtocolError("provider stream frame exceeded the size limit");
    let start = 0;
    for (let newline = chunk.indexOf("\n"); newline !== -1; newline = chunk.indexOf("\n", start)) {
      const line = this.finish(chunk.slice(start, newline));
      start = newline + 1;
      if (onLine(line.trim())) return true;
    }
    if (start < chunk.length) {
      const rest = chunk.slice(start);
      this.fragments.push(rest);
      this.pendingChars += rest.length;
      if (this.fragments.length === 1024) {
        this.parts.push(this.fragments.join(""));
        this.fragments = [];
      }
    }
    return false;
  }

  finish(tail: string): string {
    const rest = this.parts.length || this.fragments.length
      ? this.parts.concat(this.fragments, tail).join("") : tail;
    this.parts = [];
    this.fragments = [];
    this.pendingChars = 0;
    return rest;
  }
}
