/**
 * Small visual anchors shared by New enquiries, Today and Clients (server-safe).
 * Colour never carries meaning alone: every mark has a word next to it or a title.
 */
import {
  EnvelopeSimpleIcon,
  HandshakeIcon,
  PresentationIcon,
  SmileyIcon,
  SmileyMehIcon,
  SmileySadIcon,
} from "@phosphor-icons/react/ssr";
import { daysFrom, fmtFull, initials } from "@/lib/format";

/* ---------------- people and companies ---------------- */

const PALETTE = [
  { bg: "var(--l-offensive)", fg: "#fff" },
  { bg: "var(--l-grc)", fg: "#fff" },
  { bg: "var(--l-soc)", fg: "#fff" },
  { bg: "var(--l-infra)", fg: "var(--black)" },
  { bg: "var(--l-appdata)", fg: "#fff" },
  { bg: "var(--l-product)", fg: "var(--black)" },
];

/** Same name, same colour, every time (FNV-1a hash into the service-line palette). */
function paletteFor(name: string) {
  let h = 2166136261;
  for (const ch of name.trim().toLowerCase()) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 16777619);
  }
  return PALETTE[(h >>> 0) % PALETTE.length];
}

/** A coloured square with a company's initials. */
export function Monogram({ name, size = 44 }: { name: string; size?: number }) {
  const c = paletteFor(name);
  return (
    <span
      className="monogram"
      aria-hidden
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4), background: c.bg, color: c.fg }}
    >
      {initials(name) || "?"}
    </span>
  );
}

/**
 * A round avatar for a Digiinn360 person. Pass `decorative` when the name is already written
 * next to it, so screen readers don't hear it twice.
 */
export function Avatar({ name, size = 28, label, decorative }: { name: string | null | undefined; size?: number; label?: string; decorative?: boolean }) {
  const text = name ? (label ? `${label}: ${name}` : name) : (label ?? "Nobody yet");
  if (!name) {
    return (
      <span className="avatar nobody" style={{ width: size, height: size }} title={text} aria-hidden={decorative || undefined}>
        {!decorative && <span className="sr-only">{text}</span>}
        <span aria-hidden>?</span>
      </span>
    );
  }
  const c = paletteFor(name);
  return (
    <span
      className="avatar"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4), background: c.bg, color: c.fg }}
      title={text}
      aria-hidden={decorative || undefined}
    >
      <span aria-hidden>{initials(name)}</span>
      {!decorative && <span className="sr-only">{text}</span>}
    </span>
  );
}

/* ---------------- enquiries ---------------- */

export type LeadKind = "inquiry" | "demo" | "partner";
const KIND_ICON = { inquiry: EnvelopeSimpleIcon, demo: PresentationIcon, partner: HandshakeIcon } as const;

/** The kind of enquiry as a big friendly icon tile. */
export function KindIcon({ kind, size = 40 }: { kind: LeadKind; size?: number }) {
  const Icon = KIND_ICON[kind];
  return (
    <span className={`kind-ico ${kind}`} style={{ width: size, height: size }} aria-hidden>
      <Icon size={Math.round(size * 0.58)} weight="duotone" />
    </span>
  );
}

/* ---------------- clients ---------------- */

export type Health = "green" | "amber" | "red";
const HEALTH_ICON = { green: SmileyIcon, amber: SmileyMehIcon, red: SmileySadIcon } as const;
const HEALTH_WORDS = { green: "Happy", amber: "Needs attention", red: "Unhappy" } as const;
const HEALTH_TITLE = {
  green: "Client health: Happy. No worries, things are on track.",
  amber: "Client health: Needs attention. Something is slipping; keep an eye on it.",
  red: "Client health: Unhappy. The client is upset or might leave; act now.",
} as const;

/** Health as a coloured badge with a face and a word. */
export function HealthBadge({ health, note, big }: { health: Health; note?: string | null; big?: boolean }) {
  const Icon = HEALTH_ICON[health];
  return (
    <span className={`hbadge ${health}${big ? " big" : ""}`} title={note ? `${HEALTH_TITLE[health]} Why: ${note}` : HEALTH_TITLE[health]}>
      <Icon size={big ? 22 : 16} weight="duotone" aria-hidden />
      {HEALTH_WORDS[health]}
    </span>
  );
}

/** "Renews in 48 days", "Renews today", "Renewal was 3 days ago", or a date when it's far off. */
export function renewsIn(date: string | null | undefined, now = new Date()): { text: string; tone: "past" | "soon" | "later" | "none" } {
  const n = daysFrom(date, now);
  if (n === null) return { text: "No renewal date", tone: "none" };
  if (n < 0) return { text: `Renewal was ${-n} day${n === -1 ? "" : "s"} ago`, tone: "past" };
  if (n === 0) return { text: "Renews today", tone: "soon" };
  if (n === 1) return { text: "Renews tomorrow", tone: "soon" };
  if (n <= 120) return { text: `Renews in ${n} days`, tone: n <= 45 ? "soon" : "later" };
  return { text: `Renews ${fmtFull(date)}`, tone: "later" };
}

/** "3 things", "1 thing". */
export const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
