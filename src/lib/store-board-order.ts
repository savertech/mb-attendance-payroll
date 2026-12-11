import { sql } from "./db";

// Same as supabase/migrations/0025_store_board_order.sql.
const SETUP = `
alter table stores add column if not exists board_row int check (board_row between 1 and 99);
alter table stores add column if not exists board_position int check (board_position between 1 and 99);
`;

const g = globalThis as unknown as { __storeBoardOrderSetup?: Promise<unknown> };
/** Makes sure stores.board_row and stores.board_position exist (dashboard card arrangement). */
export function ensureStoreBoardOrder(): Promise<unknown> {
  g.__storeBoardOrderSetup ??= sql.unsafe(SETUP).catch((e) => {
    g.__storeBoardOrderSetup = undefined;
    throw e;
  });
  return g.__storeBoardOrderSetup;
}

export interface BoardPlaced { name: string; boardRow: number | null; boardPosition: number | null }

/** Sort by Row, then Position (left to right), then name. Stores without a Row go last; without a Position, last in their row. */
export function compareBoardOrder(a: BoardPlaced, b: BoardPlaced): number {
  const big = Number.MAX_SAFE_INTEGER;
  return (a.boardRow ?? big) - (b.boardRow ?? big)
    || (a.boardPosition ?? big) - (b.boardPosition ?? big)
    || a.name.localeCompare(b.name);
}

/**
 * Group stores into dashboard lines: one group per Row number in order, then one group for stores with no Row.
 * When no store has a Row, everything is one group (the old layout).
 */
export function boardLines<T extends BoardPlaced>(stores: T[]): T[][] {
  const sorted = [...stores].sort(compareBoardOrder);
  const lines: T[][] = [];
  let key: number | null | undefined;
  for (const s of sorted) {
    if (lines.length === 0 || s.boardRow !== key) lines.push([]);
    key = s.boardRow;
    lines.at(-1)!.push(s);
  }
  return lines;
}
