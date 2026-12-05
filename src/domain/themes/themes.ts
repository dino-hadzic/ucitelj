/**
 * Atmosphere themes. Pure presentation data: a theme can never change pedagogy.
 * To add a theme: append an entry to THEMES (and its id to THEME_IDS). That's all.
 */
export const THEME_IDS = ["dark-fantasy", "sci-fi", "cozy", "minimal", "surreal", "classic-retro", "custom"] as const;
export type ThemeId = (typeof THEME_IDS)[number];

export interface ThemePalette {
  bg: string; // page background
  panel: string; // dialogue box fill
  text: string; // primary text
  accent: string; // highlights, focus, mentor name
  border: string; // pixel frame
  dim: string; // secondary text, empty bar blocks
}

/** Colours used by the mentor portrait. Same pixel layout in every theme; only hues shift. */
export interface PortraitPalette {
  outline: string;
  hood: string;
  hoodShade: string;
  skin: string;
  skinShade: string;
  eye: string;
  glow: string;
}

export interface ThemeDef {
  id: ThemeId;
  name: string;
  blurb: string;
  palette: ThemePalette;
  portrait: PortraitPalette;
  /** Background treatment: rendered by CSS, no images required. */
  background: "stars" | "grid" | "embers" | "plain" | "drift" | "scanlines";
  frame: "double" | "single" | "rounded" | "notched";
}

const basePortrait: PortraitPalette = {
  outline: "#0b0a10",
  hood: "#2c2346",
  hoodShade: "#1a1430",
  skin: "#c9b8a6",
  skinShade: "#8f7d70",
  eye: "#f2e9d0",
  glow: "#9fd4ff",
};

export const THEMES: Record<ThemeId, ThemeDef> = {
  "dark-fantasy": {
    id: "dark-fantasy",
    name: "Dark Fantasy",
    blurb: "Candlelit, hushed, a little ominous.",
    palette: { bg: "#0d0b14", panel: "#08070c", text: "#ece6d6", accent: "#d9a441", border: "#ece6d6", dim: "#5d566e" },
    portrait: basePortrait,
    background: "embers",
    frame: "double",
  },
  "sci-fi": {
    id: "sci-fi",
    name: "Sci-Fi",
    blurb: "Terminal glow from a ship that hums.",
    palette: { bg: "#03110f", panel: "#020a09", text: "#b8ffe9", accent: "#3cf2c2", border: "#3cf2c2", dim: "#2c6b5d" },
    portrait: { ...basePortrait, hood: "#1b3a40", hoodShade: "#0f2328", skin: "#a9c4c0", skinShade: "#6d8a86", glow: "#3cf2c2" },
    background: "grid",
    frame: "notched",
  },
  cozy: {
    id: "cozy",
    name: "Cozy",
    blurb: "Tea, lamplight, a patient conversation.",
    palette: { bg: "#2a1d17", panel: "#1e1410", text: "#fbe8d0", accent: "#f2a65a", border: "#e8c9a6", dim: "#8a6a55" },
    portrait: { ...basePortrait, hood: "#5a3826", hoodShade: "#3d2519", skin: "#e0bfa0", skinShade: "#a88466", glow: "#ffcf8a" },
    background: "plain",
    frame: "rounded",
  },
  minimal: {
    id: "minimal",
    name: "Minimal",
    blurb: "Nothing but the question.",
    palette: { bg: "#111111", panel: "#111111", text: "#e8e8e8", accent: "#ffffff", border: "#8a8a8a", dim: "#555555" },
    portrait: { ...basePortrait, hood: "#2b2b2b", hoodShade: "#1a1a1a", skin: "#bdbdbd", skinShade: "#7d7d7d", glow: "#ffffff" },
    background: "plain",
    frame: "single",
  },
  surreal: {
    id: "surreal",
    name: "Surreal",
    blurb: "The colours are wrong in a way you like.",
    palette: { bg: "#1a0b2e", panel: "#10061e", text: "#ffe6fb", accent: "#7dffb0", border: "#ff7ad9", dim: "#7c4e9e" },
    portrait: { ...basePortrait, hood: "#3d1a6e", hoodShade: "#260f47", skin: "#d6b8e8", skinShade: "#9a76b0", glow: "#7dffb0" },
    background: "drift",
    frame: "double",
  },
  "classic-retro": {
    id: "classic-retro",
    name: "Classic Retro",
    blurb: "Pure 8-bit: black, white, one bold colour.",
    palette: { bg: "#000000", panel: "#000000", text: "#ffffff", accent: "#ffd700", border: "#ffffff", dim: "#6b6b6b" },
    portrait: { ...basePortrait, hood: "#24247a", hoodShade: "#141450", skin: "#e8c8a0", skinShade: "#a88a68", glow: "#ffd700" },
    background: "scanlines",
    frame: "single",
  },
  custom: {
    id: "custom",
    name: "Custom",
    blurb: "Your colours.",
    palette: { bg: "#0d0b14", panel: "#08070c", text: "#ece6d6", accent: "#d9a441", border: "#ece6d6", dim: "#5d566e" },
    portrait: basePortrait,
    background: "stars",
    frame: "double",
  },
};

export function resolveTheme(id: string, custom?: Partial<ThemePalette> | null): ThemeDef {
  const t = THEMES[(THEME_IDS as readonly string[]).includes(id) ? (id as ThemeId) : "dark-fantasy"];
  if (t.id !== "custom" || !custom) return t;
  return { ...t, palette: { ...t.palette, ...custom }, portrait: { ...t.portrait, glow: custom.accent ?? t.portrait.glow } };
}
