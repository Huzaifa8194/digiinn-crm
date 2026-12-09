/**
 * Shared, plain bits for People & access: role words and the monogram avatar.
 * No "use client" so both the server page and the client forms can use it.
 */

export type Role = "admin" | "sales" | "delivery";

export const ROLE_INFO: Record<Role, { name: string; short: string; can: string[]; cannot: string; becomes: string }> = {
  admin: {
    name: "Admin",
    short: "Admin — sees and can change everything, including people, the security log and data downloads.",
    can: ["Everything Sales and Delivery see", "Add people and change their access", "The security log and downloads"],
    cannot: "Can't be removed if they're the only admin left.",
    becomes: "They'll see everything, including the security log, People & access and data downloads, and can change other people's access.",
  },
  sales: {
    name: "Sales",
    short: "Sales — sees enquiries, clients and deals; never sees security problems found.",
    can: ["New enquiries, clients and deals", "Hand signed work over to delivery", "Project progress (not the details)"],
    cannot: "Never sees security problems found or the ready-to-test checks.",
    becomes: "They'll see new enquiries, clients and deals. They won't see security problems found or the ready-to-test checks.",
  },
  delivery: {
    name: "Delivery",
    short: "Delivery — sees the projects they work on, the team schedule and their clients.",
    can: ["Projects they're on, including problems found", "Accept or send back handovers", "The team schedule"],
    cannot: "Doesn't see new enquiries, or projects they aren't part of.",
    becomes: "They'll see the projects they work on (with problems found), the team schedule and their clients. They won't see new enquiries.",
  },
};

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const first = parts[0][0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? "") : (parts[0][1] ?? "");
  return (first + last).toUpperCase();
}

/** A round monogram, coloured by role, so people are easy to spot at a glance. */
export function Avatar({ name, role, size = 48, off = false }: { name: string; role: Role; size?: number; off?: boolean }) {
  return (
    <span
      className={`pa-avatar ${role}${off ? " off" : ""}`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}
