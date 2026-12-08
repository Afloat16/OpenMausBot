import type { DatabaseSync } from "node:sqlite";

export interface SearchHit {
  threadId: string;
  messageId: string;
  at: number;
  role: string;
  kind: string;
  snippet: string;
  matchStart: number;
  matchLength: number;
  from?: string;
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const searchText = (text: string) => text.toLowerCase().normalize("NFC");

function originalNormalizationSpan(text: string, hit: number, length: number): { start: number; length: number } {
  const stop = hit + length;
  let foldedAt = 0, start = text.length, end = 0;
  for (const { segment, index } of graphemes.segment(text)) {
    const normalized = segment.normalize("NFC");
    const next = foldedAt + normalized.length;
    if (next > hit) {
      if (normalized === segment) {
        start = Math.min(start, index + Math.max(0, hit - foldedAt));
        end = Math.max(end, index + Math.min(segment.length, stop - foldedAt));
      } else {
        const origins = new Map<string, { spans: Array<{ start: number; end: number }>; used: number }>();
        let at = index;
        for (const character of segment) {
          for (const part of character.normalize("NFD")) {
            const entry = origins.get(part) ?? { spans: [], used: 0 };
            entry.spans.push({ start: at, end: at + character.length });
            origins.set(part, entry);
          }
          at += character.length;
        }
        let normalizedAt = foldedAt;
        for (const character of normalized) {
          const overlaps = normalizedAt < stop && normalizedAt + character.length > hit;
          for (const part of character.normalize("NFD")) {
            const entry = origins.get(part)!;
            const span = entry.spans[entry.used++]!;
            if (overlaps) { start = Math.min(start, span.start); end = Math.max(end, span.end); }
          }
          normalizedAt += character.length;
        }
      }
    }
    if (next >= stop) break;
    foldedAt = next;
  }
  return { start, length: end - start };
}

function matchSpan(text: string, needle: string): { start: number; length: number } | null {
  const lowered = text.toLowerCase();
  const folded = lowered.normalize("NFC");
  let hit = folded.indexOf(needle), length = needle.length;
  if (hit < 0) return null;
  if (folded !== lowered) ({ start: hit, length } = originalNormalizationSpan(lowered, hit, length));
  if (lowered.length === text.length) return { start: hit, length };
  let at = 0, foldedAt = 0, start: number | undefined;
  for (const character of text) {
    const next = at + character.length;
    const foldedNext = foldedAt + character.toLowerCase().length;
    if (start === undefined && hit < foldedNext) start = at;
    if (hit + length <= foldedNext) return { start: start!, length: next - start! };
    at = next;
    foldedAt = foldedNext;
  }
  return null;
}

export function searchMessagesInDatabase(database: DatabaseSync, query: string, limit = 40, threadId?: string): SearchHit[] {
  const needle = searchText(query.trim());
  if (!needle) return [];
  // SQLite's built-in lower() folds ASCII only; match the query and snippet's Unicode lowercase rules.
  database.function("omb_search_lower", { deterministic: true }, (value) => typeof value === "string" ? searchText(value) : null);
  const pattern = `%${needle.replace(/([\\%_])/g, "\\$1")}%`;
  const scope = threadId ? "thread_id = ? AND " : "";
  const statement = database.prepare(
    "SELECT thread_id, id, at, role, kind, text, json_extract(json, '$.tool.name') AS tool_name, json_extract(json, '$.from.name') AS from_name FROM messages " +
      `WHERE ${scope}((kind = 'text' AND text IS NOT NULL AND omb_search_lower(text) LIKE ? ESCAPE '\\') ` +
      "   OR (kind = 'activity' AND tool_name IS NOT NULL AND omb_search_lower(tool_name) LIKE ? ESCAPE '\\')) " +
      "ORDER BY at DESC LIMIT ?",
  );
  const rows = (threadId
    ? statement.all(threadId, pattern, pattern, limit)
    : statement.all(pattern, pattern, limit)) as Array<{
    thread_id: string;
    id: string;
    at: number;
    role: string;
    kind: string;
    text: string | null;
    tool_name: string | null;
    from_name: string | null;
  }>;
  return rows.map((row) => {
    const haystack = row.kind === "activity" ? (row.tool_name ?? "") : (row.text ?? "");
    const hit = matchSpan(haystack, needle) ?? { start: 0, length: 0 };
    const start = Math.max(0, hit.start - 60);
    const end = Math.min(haystack.length, hit.start + hit.length + 90);
    const head = start > 0 ? "…" : "";
    const body = haystack.slice(start, end).replace(/\s+/g, " ").trim();
    const snippet = head + body + (end < haystack.length ? "…" : "");
    const folded = needle.replace(/\s+/g, " ");
    const match = matchSpan(snippet, folded);
    return {
      threadId: row.thread_id,
      messageId: row.id,
      at: row.at,
      role: row.role,
      kind: row.kind,
      snippet,
      matchStart: match?.start ?? head.length,
      matchLength: match?.length ?? 0,
      ...(row.from_name ? { from: row.from_name } : {}),
    };
  });
}
