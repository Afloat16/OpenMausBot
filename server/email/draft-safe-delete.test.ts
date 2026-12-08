import { beforeEach, describe, expect, it, vi } from "vitest";

import { openGuard, saveDraft } from "./client.ts";
import type { EmailAccount } from "./store.ts";

const imap = vi.hoisted(() => ({
  capabilities: new Map<string, boolean>(),
  enabled: new Set<string>(),
  flags: new Map<string, string[]>(),
  appended: [] as Buffer[],
  deleted: [] as string[],
}));

vi.mock("imapflow", () => ({ ImapFlow: class {
  capabilities = imap.capabilities;
  enabled = imap.enabled;
  on() {}
  async connect() {}
  async logout() {}
  async list() { return [{ path: "Drafts", specialUse: "\\Drafts" }]; }
  async getMailboxLock() { return { release() {} }; }
  async fetchOne(uid: string) {
    const flags = imap.flags.get(uid);
    return flags ? { uid: Number(uid), flags: new Set(flags) } : false;
  }
  async append(_path: string, raw: Buffer) {
    imap.appended.push(Buffer.from(raw));
    return { uid: 41 };
  }
  async messageDelete(uid: string) { imap.deleted.push(uid); return true; }
} }));

const account: EmailAccount = {
  address: "me@example.test", username: "fixture", password: "fixture", connectedAt: 0,
  imap: { host: "imap.example.test", port: 993, secure: true },
};

beforeEach(() => {
  imap.capabilities = new Map();
  imap.enabled = new Set();
  imap.flags = new Map([["7", ["\\Draft"]], ["8", ["\\Draft", "\\Deleted"]]]);
  imap.appended = [];
  imap.deleted = [];
});

describe("draft replacement keeps other deleted messages intact", () => {
  it.each([
    ["no extensions", []],
    ["MOVE without UIDPLUS", ["MOVE"]],
    ["rev1 with unenabled rev2", ["IMAP4rev1", "IMAP4rev2"]],
  ] as const)("saves the revision but keeps the old draft with %s", async (_name, capabilities) => {
    imap.capabilities = new Map(capabilities.map(name => [name, true]));
    expect(await saveDraft(account, openGuard, { subject: "Revised draft", text: "Updated body", replaceUid: 7 }))
      .toEqual({ mailbox: "Drafts", uid: 41, oldDraftKept: 7 });
    expect(imap.appended).toHaveLength(1);
    expect(imap.appended[0]!.toString()).toContain("Updated body");
    expect(imap.deleted).toEqual([]);
  });

  it.each([
    ["UIDPLUS", ["UIDPLUS"], []],
    ["native rev2", ["IMAP4rev2"], []],
    ["enabled rev2", ["IMAP4rev1", "IMAP4rev2"], ["IMAP4REV2"]],
  ] as const)("removes just the replaced uid with %s", async (_name, capabilities, enabled) => {
    imap.capabilities = new Map(capabilities.map(name => [name, true]));
    imap.enabled = new Set(enabled);
    expect(await saveDraft(account, openGuard, { subject: "Revised draft", text: "Updated body", replaceUid: 7 }))
      .toEqual({ mailbox: "Drafts", uid: 41, replaced: 7 });
    expect(imap.appended).toHaveLength(1);
    expect(imap.deleted).toEqual(["7"]);
  });

  it("saves a new draft on a rev1 server without extensions", async () => {
    expect(await saveDraft(account, openGuard, { subject: "New draft", text: "Body" }))
      .toEqual({ mailbox: "Drafts", uid: 41 });
    expect(imap.appended).toHaveLength(1);
    expect(imap.deleted).toEqual([]);
  });
});
