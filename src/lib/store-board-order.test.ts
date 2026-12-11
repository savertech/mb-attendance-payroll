import { describe, it, expect } from "vitest";
import { boardLines } from "./store-board-order";

const s = (name: string, boardRow: number | null, boardPosition: number | null) => ({ name, boardRow, boardPosition });
const names = (lines: { name: string }[][]) => lines.map((l) => l.map((x) => x.name));

describe("boardLines", () => {
  it("keeps one line in name order when no Row is set", () => {
    expect(names(boardLines([s("C", null, null), s("A", null, null), s("B", null, 2)]))).toEqual([["B", "A", "C"]]);
  });
  it("puts each Row on its own line, Position left to right, unnumbered stores last", () => {
    const lines = boardLines([
      s("Zeta", 2, 1), s("Alpha", 1, 3), s("Beta", 1, 1), s("Gamma", null, null), s("Delta", 1, null), s("Eta", 2, 1), s("Omega", 3, 2),
    ]);
    expect(names(lines)).toEqual([["Beta", "Alpha", "Delta"], ["Eta", "Zeta"], ["Omega"], ["Gamma"]]);
  });
});
