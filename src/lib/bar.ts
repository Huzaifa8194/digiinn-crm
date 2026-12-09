/**
 * "Your bar": the personal strip across the top of every page. Everyone picks what's on it, in
 * what order, how it looks and what it calls them. Shared by the server (validation, defaults)
 * and the browser (the bar and its customise panel). No server-only imports here.
 */
import { z } from "zod";

export const TILE_IDS = ["myGoal", "todo", "myDeals", "teamGoal", "pace", "reminders", "leads", "handovers", "weeks", "clock"] as const;
export type TileId = (typeof TILE_IDS)[number];

export const TILES: Record<TileId, { name: string; what: string; sales?: boolean; leads?: boolean }> = {
  myGoal: { name: "My goal", what: "What you've signed this quarter against a goal you set yourself.", sales: true },
  todo: { name: "Due today", what: "Your deals whose next step is due today or late.", sales: true },
  myDeals: { name: "My open deals", what: "How many deals you own and what they're worth.", sales: true },
  teamGoal: { name: "Team goal", what: "How much the whole team has signed toward the quarter's goal." },
  pace: { name: "Team pace", what: "Signed per week lately, against what's needed per week." },
  reminders: { name: "Reminders", what: "Your reminders that are due now. Tap to open them." },
  leads: { name: "New enquiries", what: "Website enquiries nobody has picked up yet.", leads: true },
  handovers: { name: "Handovers waiting", what: "Won deals waiting for Delivery to accept them." },
  weeks: { name: "Weeks left", what: "How much of the quarter is left, week by week." },
  clock: { name: "Clocks", what: "The time here and in a second city, for calls abroad." },
};

export const THEMES = ["night", "pitch", "floodlight", "sunset", "gold"] as const;
export type Theme = (typeof THEMES)[number];
export const THEME_INFO: Record<Theme, { name: string; feel: string }> = {
  night: { name: "Stadium night", feel: "Black and gold, like the broadcast scoreboard." },
  pitch: { name: "Fresh pitch", feel: "Deep green with mowing stripes." },
  floodlight: { name: "Floodlight", feel: "Bright and light, easy on a sunny desk." },
  sunset: { name: "Karachi sunset", feel: "Warm dusk colours for the long days." },
  gold: { name: "Trophy gold", feel: "Bold gold, for a quarter you mean to win." },
};

export const CITIES = {
  none: { name: "No second clock", tz: "" },
  dubai: { name: "Dubai", tz: "Asia/Dubai" },
  riyadh: { name: "Riyadh", tz: "Asia/Riyadh" },
  doha: { name: "Doha", tz: "Asia/Qatar" },
  london: { name: "London", tz: "Europe/London" },
  newyork: { name: "New York", tz: "America/New_York" },
  singapore: { name: "Singapore", tz: "Asia/Singapore" },
} as const;
export type City = keyof typeof CITIES;

export const GREETINGS = {
  time: "Good morning / afternoon / evening",
  salaam: "Assalam-o-Alaikum",
  hey: "Hey there",
  none: "No greeting",
} as const;
export type Greeting = keyof typeof GREETINGS;

export const BarPrefsSchema = z.object({
  v: z.literal(1).default(1),
  name: z.string().trim().max(40).default(""),
  greeting: z.enum(Object.keys(GREETINGS) as [Greeting, ...Greeting[]]).default("time"),
  focus: z.string().trim().max(140).default(""),
  tiles: z.array(z.enum(TILE_IDS)).max(TILE_IDS.length).default([]),
  theme: z.enum(THEMES).default("night"),
  size: z.enum(["comfy", "compact", "mini"]).default("comfy"),
  myGoal: z.number().finite().min(0).max(1e12).nullable().default(null),
  city: z.enum(Object.keys(CITIES) as [City, ...City[]]).default("dubai"),
});
export type BarPrefs = z.infer<typeof BarPrefsSchema>;

/** Tiles someone may see, by role (no enquiries tile for people who can't open enquiries). */
export function tilesFor(role: string): TileId[] {
  return TILE_IDS.filter((t) => (TILES[t].leads ? role !== "delivery" : true));
}

/** A sensible first bar for each role; everyone can change it. */
export function defaultPrefs(role: string): BarPrefs {
  const tiles: TileId[] =
    role === "delivery"
      ? ["handovers", "reminders", "weeks", "clock"]
      : role === "admin"
        ? ["teamGoal", "pace", "leads", "handovers", "reminders", "clock"]
        : ["myGoal", "todo", "myDeals", "teamGoal", "reminders", "clock"];
  return BarPrefsSchema.parse({ tiles });
}

/** Read stored prefs, falling back to defaults for anything missing or no longer valid. */
export function readPrefs(raw: unknown, role: string): BarPrefs {
  const base = defaultPrefs(role);
  const p = BarPrefsSchema.safeParse(raw ?? {});
  if (!p.success) return base;
  const allowed = new Set(tilesFor(role));
  const stored = raw && typeof raw === "object" && "tiles" in raw;
  return { ...p.data, tiles: (stored ? p.data.tiles : base.tiles).filter((t, i, a) => allowed.has(t) && a.indexOf(t) === i) };
}

/** Numbers the tiles show. Worked out on the server for the signed-in person. */
export type BarData = {
  firstName: string;
  quarter: { label: string; week: number; weeks: number; weeksLeft: number };
  team: { target: number; scored: number; runRate: number; requiredRate: number; needed: number };
  mine: { signed: number; openCount: number; openPkr: number; dueToday: number; late: number };
  newLeads: number;
  pendingHandovers: number;
  remindersDue: number;
};
