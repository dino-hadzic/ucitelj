/**
 * Veyl — the mentor. Original pixel art, 32×32, authored as a left half that is mirrored,
 * plus per-expression overlays. Palette keys map to the theme's PortraitPalette so the same
 * character is recoloured by atmosphere without changing who he is.
 *
 *  O outline · H hood · h hood shade (face in shadow) · S skin · s skin shade · E eye core · G glow
 */
import type { Expression } from "@/domain/personalities/personalities";

const LEFT_HALF = [
  "................",
  "...........OOOOO",
  ".........OOHHHHH",
  "........OHHHHHHH",
  ".......OHHHHHHHH",
  "......OHHHHHHHHH",
  "......OHHHHhhhhh",
  ".....OHHHHhhhhhh",
  ".....OHHHhhhhhhh",
  ".....OHHhhhhhhhh",
  "....OHHHhhhhhhhh",
  "....OHHhhhhhhhhh",
  "....OHHhhhhhhhhh",
  "....OHHhhhhsssss",
  "....OHHhhhsSSSSS",
  "....OHHhhhsSSSSS",
  "...OHHHhhhsSSSSS",
  "...OHHHhhhssSSSS",
  "...OHHHHhhhsSSSS",
  "...OHHHHhhhssSSS",
  "..OHHHHHHhhhssSS",
  "..OHHHHHHHhhhsss",
  "..OHHHHHHHHhhhhh",
  ".OHHHHHHHHHHhhhh",
  ".OHHHHHHHHHHHhhG",
  "OHHHHHHHHHHHHHhG",
  "OHHHHHHHHHHHHHHh",
  "OHHHHHHHHHHHhHHH",
  "OHHHHHHHHHHhHHHH",
  "OHHHHHHHHHhHHHHH",
  "OHHHHHHHHHHHHHHH",
  "OOOOOOOOOOOOOOOO",
];

export const BASE: string[] = LEFT_HALF.map((row) => row + row.split("").reverse().join(""));

type Px = [row: number, col: number, key: string];
const eyes = (row: number, l: number[], r: number[], k = "E"): Px[] => [...l.map((c) => [row, c, k] as Px), ...r.map((c) => [row, c, k] as Px)];
const mouth = (cells: [number, number][], k = "O"): Px[] => cells.map(([r, c]) => [r, c, k] as Px);

const NEUTRAL_EYES = eyes(11, [12, 13], [18, 19]);
const NEUTRAL_MOUTH = mouth([[18, 15], [18, 16]]);

export const EXPRESSION_OVERLAYS: Record<Expression | "blink", Px[]> = {
  idle: [...NEUTRAL_EYES, ...NEUTRAL_MOUTH],
  blink: [...eyes(11, [12, 13], [18, 19], "O"), ...NEUTRAL_MOUTH],
  listening: [...eyes(11, [12, 13], [18, 19], "G"), ...eyes(10, [12], [19], "G"), ...NEUTRAL_MOUTH],
  thinking: [...eyes(10, [13, 14], [19, 20]), ...mouth([[18, 16], [18, 17]])],
  speaking: [...NEUTRAL_EYES, ...mouth([[18, 15], [18, 16], [19, 15], [19, 16]])],
  curious: [...eyes(11, [12, 13], [18, 19]), ...eyes(10, [12, 13], [], "G"), ...mouth([[18, 16]])],
  confused: [...eyes(11, [12, 13], []), ...eyes(12, [], [18, 19]), ...mouth([[18, 14], [19, 15], [18, 16], [19, 17]])],
  challenging: [...eyes(11, [13], [18]), ...eyes(10, [12], [19], "O"), ...mouth([[18, 14], [18, 15], [18, 16], [17, 17]])],
  satisfied: [...eyes(11, [12, 13], [18, 19], "G"), ...mouth([[18, 14], [19, 15], [19, 16], [18, 17]])],
  encouraging: [...eyes(11, [12, 13], [18, 19]), ...eyes(10, [13], [18], "G"), ...mouth([[18, 14], [19, 15], [19, 16], [18, 17]])],
  serious: [...eyes(11, [12, 13], [18, 19]), ...mouth([[18, 14], [18, 15], [18, 16], [18, 17]])],
};

/** 5×5 floating rune (shown near the shoulder; pulses while thinking). */
export const RUNE = ["..G..", ".G.G.", "G.G.G", ".G.G.", "..G.."];

export function compose(expression: Expression | "blink"): string[] {
  const grid = BASE.map((r) => r.split(""));
  for (const [r, c, k] of EXPRESSION_OVERLAYS[expression] ?? EXPRESSION_OVERLAYS.idle) if (grid[r]?.[c] !== undefined) grid[r][c] = k;
  return grid.map((r) => r.join(""));
}

/** Merge horizontal runs of the same colour into rects to keep the SVG small. */
export function toRuns(grid: string[]): { x: number; y: number; w: number; k: string }[] {
  const runs: { x: number; y: number; w: number; k: string }[] = [];
  grid.forEach((row, y) => {
    let x = 0;
    while (x < row.length) {
      const k = row[x];
      let w = 1;
      while (x + w < row.length && row[x + w] === k) w++;
      if (k !== ".") runs.push({ x, y, w, k });
      x += w;
    }
  });
  return runs;
}
