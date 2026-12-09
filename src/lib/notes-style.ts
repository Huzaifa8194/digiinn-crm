/**
 * How sticky notes look, and the pet that looks after them. Shared by the server (validation)
 * and the browser. A note's look is stored in its `color` column as "paper~font~sticker"
 * (an old note that just says "yellow" still reads fine).
 */

export const PAPERS = {
  yellow: "Classic yellow",
  green: "Mint",
  blue: "Sky",
  pink: "Blush",
  white: "Plain white",
  lined: "Lined notebook",
  grid: "Graph paper",
  kraft: "Brown kraft",
  mango: "Mango",
  sunset: "Sunset",
  lagoon: "Lagoon",
  jamun: "Jamun",
  confetti: "Confetti",
  chalk: "Chalkboard",
  starry: "Starry night",
  pitch: "Cricket pitch",
} as const;
export type Paper = keyof typeof PAPERS;

export const FONTS = { ui: "Clean", hand: "Handwritten", marker: "Marker", type: "Typewriter" } as const;
export type NoteFont = keyof typeof FONTS;

export const STICKERS = {
  none: "",
  star: "⭐",
  pin: "📌",
  fire: "🔥",
  tea: "☕",
  bat: "🏏",
  money: "💰",
  heart: "❤️",
  tick: "✅",
  bulb: "💡",
  phone: "📞",
  party: "🎉",
} as const;
export type Sticker = keyof typeof STICKERS;

export type NoteStyle = { paper: Paper; font: NoteFont; sticker: Sticker };

const has = <T extends object>(o: T, k: string): k is Extract<keyof T, string> => Object.prototype.hasOwnProperty.call(o, k);

export function parseNoteStyle(raw: string | null | undefined): NoteStyle {
  const [p = "yellow", f = "ui", s = "none"] = String(raw ?? "").split("~");
  return { paper: has(PAPERS, p) ? p : "yellow", font: has(FONTS, f) ? f : "ui", sticker: has(STICKERS, s) ? s : "none" };
}
export const formatNoteStyle = (s: NoteStyle) => `${s.paper}~${s.font}~${s.sticker}`;
/** True only for a style this app could have written. */
export function isNoteStyle(raw: unknown): raw is string {
  if (typeof raw !== "string" || raw.length > 40) return false;
  const parts = raw.split("~");
  return parts.length <= 3 && has(PAPERS, parts[0]) && (parts[1] === undefined || has(FONTS, parts[1])) && (parts[2] === undefined || has(STICKERS, parts[2]));
}

export const BOARDS = {
  plain: "Plain",
  cork: "Corkboard",
  chalk: "Chalkboard",
  desk: "Wooden desk",
  pitch: "Cricket pitch",
  starry: "Starry night",
  dots: "Dotted paper",
  sunset: "Sunset",
} as const;
export type Board = keyof typeof BOARDS;
/** Boards dark enough that the writing around the notes turns light. */
export const DARK_BOARDS: Board[] = ["chalk", "desk", "pitch", "starry", "cork"];

export const PETS = {
  cat: { name: "Billu", kind: "Cat", color: "ginger" },
  bird: { name: "Chirya", kind: "Sparrow", color: "cocoa" },
  ball: { name: "Gendu", kind: "Cricket ball", color: "red" },
  blob: { name: "Mochi", kind: "Jelly blob", color: "mint" },
  none: { name: "", kind: "No pet, just a button", color: "" },
} as const;
export type Pet = keyof typeof PETS;

export const PET_COLORS = {
  ginger: "#f2a65a",
  cocoa: "#b07a52",
  grey: "#a3adb5",
  midnight: "#4a4f5c",
  cream: "#f1e2c4",
  rose: "#f4a7b9",
  sky: "#8ec5ff",
  mint: "#8fe0bf",
  lilac: "#c3b1ff",
  red: "#c8323c",
  white: "#f7f4ec",
  pink: "#ff7eb3",
} as const;
export type PetColor = keyof typeof PET_COLORS;
