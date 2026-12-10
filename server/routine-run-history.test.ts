import { expect, it } from "vitest";

import { evictRuns } from "./routine-run-history.ts";
import type { RoutineRun } from "./routines.ts";

const run = (id: string, routineId: string, status: RoutineRun["status"] = "completed") => ({ id, routineId, status }) as RoutineRun;

it("drops the oldest ended rows of the routine that holds the most, never one that has not ended", () => {
  const runs = [run("daily-1", "daily"), run("busy-1", "busy", "running"), ...Array.from({ length: 6 }, (_, index) => run(`busy-${index + 2}`, "busy")), run("daily-2", "daily"), run("weekly-1", "weekly", "waiting")];
  evictRuns(runs, 7);
  expect(runs.map((row) => row.id)).toEqual(["daily-1", "busy-1", "busy-5", "busy-6", "busy-7", "daily-2", "weekly-1"]);
  evictRuns(runs, 7);
  expect(runs).toHaveLength(7);
});

it("stops when only rows that have not ended are left", () => {
  const runs = [run("a", "one", "queued"), run("b", "one", "running"), run("c", "two")];
  evictRuns(runs, 1);
  expect(runs.map((row) => row.id)).toEqual(["a", "b"]);
});

it("breaks equal history counts by the first ended row, keeping the surviving rows in their original order", () => {
  const runs = [
    run("b-active", "b", "running"), run("a1", "a"), run("b1", "b"), run("c1", "c"),
    run("a2", "a"), run("b2", "b"), run("c2", "c"), run("a3", "a"), run("b3", "b"), run("b4", "b"),
  ];
  const original = runs.slice();
  evictRuns(runs, 6);
  expect(runs).toEqual([original[0], original[3], original[6], original[7], original[8], original[9]]);
  for (const row of runs) expect(original).toContain(row);
  evictRuns(runs, 5);
  expect(runs.map((row) => row.id)).toEqual(["b-active", "c2", "a3", "b3", "b4"]);
});

it("retains the newest equal share when a large batch of runs has ended", () => {
  const runs = Array.from({ length: 20_000 }, (_, index) => run(String(index), String(index % 100)));
  const expected = runs.slice(-2_000);
  evictRuns(runs, 2_000);
  expect(runs).toEqual(expected);
});

it("keeps every active status even when active rows alone exceed the cap", () => {
  const active = [run("queued", "one", "queued"), run("running", "two", "running"), run("waiting", "one", "waiting")];
  const runs = [run("failed", "two", "failed"), active[0]!, run("ended", "one"), active[1]!, active[2]!];
  evictRuns(runs, 1);
  expect(runs).toEqual(active);
});
