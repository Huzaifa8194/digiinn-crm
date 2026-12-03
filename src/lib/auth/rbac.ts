import "server-only";
import { redirect } from "next/navigation";
import type { SessionUser } from "./session";

export type Role = SessionUser["role"];

/**
 * What each role may reach. Enforced on the server in every page and action;
 * the nav only mirrors it.
 *
 * - admin: everything, including users, exports and the audit log.
 * - sales: leads, accounts, deals; engagement status only (never findings or Go/No-Go detail).
 * - delivery: engagements they're assigned to (scope, RoE, findings), the bench, accounts they manage.
 */
export const CAN = {
  leads: ["admin", "sales"],
  pipeline: ["admin", "sales", "delivery"],
  dealEdit: ["admin", "sales"],
  handoverDecide: ["admin", "delivery"],
  accounts: ["admin", "sales", "delivery"],
  contactsAll: ["admin", "sales"],
  engagements: ["admin", "sales", "delivery"],
  engagementDetail: ["admin", "delivery"],
  findings: ["admin", "delivery"],
  bench: ["admin", "delivery"],
  radar: ["admin", "sales", "delivery"],
  wire: ["admin", "sales", "delivery"],
  leadership: ["admin"],
  watchtower: ["admin"],
  users: ["admin"],
  export: ["admin"],
  override: ["admin"],
} as const satisfies Record<string, readonly Role[]>;

export type Capability = keyof typeof CAN;

export const can = (role: Role, cap: Capability) => (CAN[cap] as readonly Role[]).includes(role);

export function requireCan(user: { role: Role }, cap: Capability): void {
  if (!can(user.role, cap)) redirect("/?denied=" + cap);
}
