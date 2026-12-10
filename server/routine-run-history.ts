import type { RoutineRun } from "./routines.ts";

const ACTIVE = new Set<RoutineRun["status"]>(["queued", "running", "waiting"]);

/** Keeps at most `max` run rows. A row that has not ended is never dropped: it owns its run's stop, limit and events.
 * Each row dropped is the oldest ended one of the routine holding the most of them, so a routine that runs every few
 * minutes uses up its own history and not the others'. */
export function evictRuns(runs: RoutineRun[], max: number): void {
  let excess = runs.length - max;
  if (excess <= 0) return;
  const ended = new Map<string, number>();
  for (const run of runs) if (!ACTIVE.has(run.status)) ended.set(run.routineId, (ended.get(run.routineId) ?? 0) + 1);
  let low = 0, high = 0, most = "";
  for (const [routineId, count] of ended) if (count > high) [most, high] = [routineId, count];
  if (!high) return;
  if (excess === 1) {
    runs.splice(runs.findIndex((run) => run.routineId === most && !ACTIVE.has(run.status)), 1);
    return;
  }
  while (low < high) {
    const ceiling = Math.floor((low + high) / 2);
    let removed = 0;
    for (const count of ended.values()) removed += Math.max(0, count - ceiling);
    if (removed > excess) low = ceiling + 1; else high = ceiling;
  }
  for (const count of ended.values()) excess -= Math.max(0, count - low);
  for (const [routineId, count] of ended) {
    const next = excess > 0 && count >= low ? 1 : 0;
    ended.set(routineId, Math.max(0, count - low) + next);
    excess -= next;
  }
  let kept = 0;
  for (const run of runs) {
    const remove = ended.get(run.routineId) ?? 0;
    if (!ACTIVE.has(run.status) && remove > 0) ended.set(run.routineId, remove - 1);
    else runs[kept++] = run;
  }
  runs.length = kept;
}
