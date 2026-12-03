/**
 * Seeds the LOCAL embedded database with synthetic demo data.
 * Every organisation and person here is invented. Refuses to touch a DATABASE_URL.
 *
 *   npm run seed          (stop the dev server first: PGlite is single-process)
 */
import path from "node:path";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { hash } from "@node-rs/argon2";
import * as schema from "../src/db/schema";
import { PIPELINES, LIFECYCLES, dealThread, engThread, type DealType, type EngType, type Ball } from "../src/lib/stages";

if (process.env.DATABASE_URL) {
  console.error("DATABASE_URL is set. The seed only writes demo data to the local PGlite database.");
  process.exit(1);
}

const root = process.cwd();
const dataDir = path.join(root, ".data", "pglite");
rmSync(dataDir, { recursive: true, force: true });
mkdirSync(path.dirname(dataDir), { recursive: true });

const DAY = 86_400_000;
const now = Date.now();
const day = (n: number) => new Date(now + n * DAY);
const iso = (n: number) => day(n).toISOString().slice(0, 10);

let seedN = 7;
const rand = () => ((seedN = (seedN * 16807) % 2147483647) / 2147483647);
const pick = <T,>(a: readonly T[]) => a[Math.floor(rand() * a.length)];

async function main() {
  const client = await PGlite.create(dataDir);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: path.join(root, "drizzle") });

  // ---------- people (invented) ----------
  const people = [
    { key: "admin", email: "admin@digiinn360.local", name: "Office Admin", title: "COO (demo)", role: "admin" as const },
    { key: "ayesha", email: "ayesha@digiinn360.local", name: "Ayesha Malik", title: "Business Development Lead", role: "sales" as const },
    { key: "bilal", email: "bilal@digiinn360.local", name: "Bilal Qureshi", title: "Account Executive, Gulf", role: "sales" as const },
    { key: "sana", email: "sana@digiinn360.local", name: "Sana Javed", title: "Head of Offensive Security", role: "delivery" as const },
    { key: "hamza", email: "hamza@digiinn360.local", name: "Hamza Siddiqui", title: "Senior Penetration Tester", role: "delivery" as const },
    { key: "zainab", email: "zainab@digiinn360.local", name: "Zainab Ali", title: "Penetration Tester", role: "delivery" as const },
    { key: "fatima", email: "fatima@digiinn360.local", name: "Fatima Raza", title: "Account Manager · GRC Lead", role: "delivery" as const },
    { key: "usman", email: "usman@digiinn360.local", name: "Usman Tariq", title: "SOC Lead", role: "delivery" as const },
  ];
  const creds: string[] = [];
  const U: Record<string, string> = {};
  for (const p of people) {
    const pw = randomBytes(12).toString("base64url");
    creds.push(`${p.role.padEnd(9)} ${p.email.padEnd(28)} ${pw}`);
    const [row] = await db
      .insert(schema.users)
      .values({
        email: p.email,
        name: p.name,
        title: p.title,
        role: p.role,
        passwordHash: await hash(pw, { memoryCost: 19456, timeCost: 2, parallelism: 1, algorithm: 2 }),
        mustChangePassword: false,
      })
      .returning({ id: schema.users.id });
    U[p.key] = row.id;
  }

  // ---------- accounts (invented) ----------
  type A = Partial<typeof schema.accounts.$inferInsert> & { key: string; name: string };
  const acc: A[] = [
    { key: "margalla", name: "Margalla Capital Bank", kind: "client", industry: "Banking", city: "Islamabad", ownerId: U.fatima, salesOwnerId: U.ayesha, renewalDate: iso(48), nextAuditFramework: "SBP ETGRMF", nextAuditDate: iso(74), lastPentestAt: iso(-320), health: "green" },
    { key: "kohsar", name: "Kohsar Telecom", kind: "client", industry: "Telecom", city: "Islamabad", ownerId: U.fatima, salesOwnerId: U.ayesha, renewalDate: iso(21), nextAuditFramework: "PTA CSF", nextAuditDate: iso(130), lastPentestAt: iso(-200), health: "amber", healthNote: "ShadowAD licence expiring; champion moved to another role." },
    { key: "pothwar", name: "Pothwar Cement", kind: "prospect", industry: "Manufacturing", city: "Chakwal", salesOwnerId: U.ayesha },
    { key: "gulfremit", name: "Gulf Remit LLC", kind: "prospect", industry: "Payments", country: "UAE", city: "Dubai", salesOwnerId: U.bilal, nextAuditFramework: "PCI DSS 4.0", nextAuditDate: iso(73) },
    { key: "phd", name: "Provincial Health Directorate", kind: "prospect", industry: "Government", city: "Lahore", salesOwnerId: U.ayesha },
    { key: "nur", name: "Nur Diagnostics", kind: "client", industry: "Healthcare", city: "Islamabad", ownerId: U.fatima, salesOwnerId: U.ayesha, renewalDate: iso(95), lastPentestAt: iso(-340), health: "amber", healthNote: "Last pentest 11 months ago; 2 highs never retested." },
    { key: "chenab", name: "Chenab Textiles", kind: "prospect", industry: "Textiles", city: "Faisalabad", salesOwnerId: U.ayesha },
    { key: "northbay", name: "NorthBay Fintech", kind: "client", industry: "Fintech", country: "Saudi Arabia", city: "Riyadh", ownerId: U.sana, salesOwnerId: U.bilal, nextAuditFramework: "SAMA CSF", nextAuditDate: iso(110), health: "green" },
    { key: "saffron", name: "Saffron Logistics", kind: "client", industry: "Logistics", city: "Karachi", ownerId: U.fatima, salesOwnerId: U.bilal, renewalDate: iso(160), health: "green" },
    { key: "kestrel", name: "Kestrel Insurance", kind: "client", industry: "Insurance", city: "Islamabad", ownerId: U.fatima, salesOwnerId: U.ayesha, renewalDate: iso(33), nextAuditFramework: "ISO 27001 surveillance", nextAuditDate: iso(58), lastPentestAt: iso(-150), health: "red", healthNote: "SOC SLA breached twice in November; CIO unhappy." },
    { key: "delta", name: "Indus Delta Power", kind: "prospect", industry: "Energy", city: "Karachi", salesOwnerId: U.bilal, nextAuditFramework: "NEPRA security directive", nextAuditDate: iso(150) },
    { key: "alwadi", name: "Al Wadi Exchange", kind: "client", industry: "Exchange house", country: "Oman", city: "Muscat", ownerId: U.sana, salesOwnerId: U.bilal, renewalDate: iso(12), health: "amber", healthNote: "Retest window closes in 9 days; client hasn't fixed 1 critical." },
    { key: "potohar", name: "Potohar Microfinance", kind: "client", industry: "Microfinance", city: "Rawalpindi", ownerId: U.fatima, salesOwnerId: U.ayesha, lastPentestAt: iso(-380), nextAuditFramework: "SBP ETGRMF", nextAuditDate: iso(100), health: "green" },
    { key: "cloudnest", name: "CloudNest Pakistan", kind: "prospect", industry: "SaaS", city: "Lahore", salesOwnerId: U.ayesha },
    { key: "bazaar", name: "Bazaarline", kind: "prospect", industry: "E-commerce", city: "Lahore", salesOwnerId: U.bilal, nextAuditFramework: "PCI DSS 4.0", nextAuditDate: iso(140) },
    { key: "falcon", name: "Falcon IT Distribution", kind: "partner", industry: "Reseller", country: "UAE", city: "Dubai", salesOwnerId: U.bilal, partnerTier: "Gold", partnerTerritory: "UAE, Oman" },
    { key: "securegrid", name: "SecureGrid MSSP", kind: "partner", industry: "MSSP", country: "Qatar", city: "Doha", salesOwnerId: U.bilal, partnerTier: "Registered", partnerTerritory: "Qatar" },
  ];
  const AC: Record<string, string> = {};
  for (const a of acc) {
    const { key, ...v } = a;
    const [row] = await db.insert(schema.accounts).values(v as typeof schema.accounts.$inferInsert).returning({ id: schema.accounts.id });
    AC[key] = row.id;
  }

  // ---------- contacts ----------
  const contactRows: (typeof schema.contacts.$inferInsert)[] = [
    { accountId: AC.margalla, name: "Imran Shah", title: "CISO", email: "imran.shah@margalla.example", phone: "+92 51 000 1001", roles: ["ciso", "approver", "auth_signer"] },
    { accountId: AC.margalla, name: "Nadia Khan", title: "IT Security Manager", email: "nadia.k@margalla.example", phone: "+92 300 000 1002", roles: ["technical", "emergency", "report_recipient"] },
    { accountId: AC.kohsar, name: "Faraz Ahmed", title: "Head of Infrastructure", email: "faraz@kohsar.example", phone: "+92 51 000 2001", roles: ["technical", "approver"] },
    { accountId: AC.kohsar, name: "Hina Butt", title: "Procurement", email: "hina.b@kohsar.example", phone: "", roles: ["procurement"] },
    { accountId: AC.gulfremit, name: "Omar Al Hashimi", title: "CTO", email: "omar@gulfremit.example", phone: "+971 4 000 3001", roles: ["approver", "auth_signer"] },
    { accountId: AC.nur, name: "Dr. Saima Iqbal", title: "Director IT", email: "saima@nurdx.example", phone: "+92 51 000 4001", roles: ["approver", "report_recipient"] },
    { accountId: AC.northbay, name: "Khalid Al Otaibi", title: "Security Lead", email: "khalid@northbay.example", phone: "+966 11 000 5001", roles: ["technical", "emergency", "report_recipient", "auth_signer"] },
    { accountId: AC.kestrel, name: "Asad Mehmood", title: "CIO", email: "asad@kestrel.example", phone: "+92 51 000 6001", roles: ["approver", "ciso"] },
    { accountId: AC.alwadi, name: "Salim Al Busaidi", title: "IT Manager", email: "salim@alwadi.example", phone: "+968 2 000 7001", roles: ["technical", "emergency", "report_recipient"] },
    { accountId: AC.saffron, name: "Rehan Ali", title: "IT Head", email: "rehan@saffron.example", phone: "+92 21 000 8001", roles: ["technical", "approver"] },
    { accountId: AC.potohar, name: "Mehwish Akram", title: "Compliance Officer", email: "mehwish@potohar.example", phone: "", roles: ["approver"] },
    { accountId: AC.falcon, name: "Rajiv Menon", title: "Channel Director", email: "rajiv@falcon.example", phone: "+971 4 000 9001", roles: ["approver"] },
  ];
  const insertedContacts = await db.insert(schema.contacts).values(contactRows).returning({ id: schema.contacts.id, accountId: schema.contacts.accountId, name: schema.contacts.name });

  // ---------- deals ----------
  type D = {
    key: string; acct: string; title: string; type: DealType; line: (typeof schema.deals.$inferInsert)["line"]; product?: string;
    stage: string; call: "commit" | "best" | "pipeline"; value: number; currency?: "PKR" | "USD" | "AED" | "SAR";
    close: number; owner: string; trigger?: [NonNullable<(typeof schema.deals.$inferInsert)["triggerKind"]>, string, number];
    next: string; due: number; effort?: number; balls: Ball[]; handover?: "pending" | "accepted"; lost?: string;
    tender?: [string, number, number, number]; poc?: [string, boolean][]; pocEnds?: number; partner?: string;
  };
  const FX = { PKR: 1, USD: 280.5, AED: 76.35, SAR: 74.75 } as const;
  const dealsSpec: D[] = [
    { key: "d1", acct: "gulfremit", title: "PCI DSS penetration test + segmentation", type: "service", line: "offensive", stage: "Proposal sent", call: "commit", value: 42000, currency: "USD", close: 18, owner: "bilal", trigger: ["compliance", "PCI DSS 4.0", 73], next: "Walk CTO through segmentation scope", due: 2, effort: 24, balls: ["1", "4", ".", "2", "4", "2"] },
    { key: "d2", acct: "kohsar", title: "ShadowAD renewal + 2,000 seats", type: "product", line: "product", product: "ShadowAD", stage: "Quote", call: "commit", value: 9800000, close: 20, owner: "ayesha", trigger: ["renewal", "Licence expiry", 21], next: "Revised quote with multi-year option", due: 1, balls: ["4", "2", ".", ".", "1", "2"] },
    { key: "d3", acct: "margalla", title: "Annual red team exercise", type: "service", line: "offensive", stage: "Procurement", call: "commit", value: 14500000, close: 25, owner: "ayesha", trigger: ["compliance", "SBP ETGRMF", 74], next: "Vendor registration documents to procurement", due: 3, effort: 40, balls: ["4", "6", "2", "1", "2", "4"] },
    { key: "d4", acct: "phd", title: "Hospital network VAPT (tender PPRA-2026-118)", type: "tender", line: "infra", stage: "Submitted", call: "best", value: 22000000, close: 40, owner: "ayesha", trigger: ["tender", "PPRA tender", 9], next: "Prepare for technical evaluation presentation", due: 9, balls: ["1", "2", "4", "2", "1", "."], tender: ["PPRA-2026-118", -6, -1, 60] },
    { key: "d5", acct: "nur", title: "Web app + API pentest and retest", type: "service", line: "appdata", stage: "Scoping call", call: "pipeline", value: 3400000, close: 45, owner: "ayesha", trigger: ["incident", "Patient portal exposure", 30], next: "Chase scoping call — no reply to 2 emails", due: -4, balls: ["4", "1", ".", ".", "W", "W"] },
    { key: "d6", acct: "chenab", title: "ISO 27001 gap assessment", type: "service", line: "grc", stage: "Qualified", call: "pipeline", value: 4200000, close: 60, owner: "ayesha", trigger: ["mandate", "EU buyer audit", 120], next: "Send ISO 27001 readiness questionnaire", due: 5, balls: [".", "1", "2", "1", "4", "1"] },
    { key: "d7", acct: "northbay", title: "Mobile + API pentest (SAMA CSF)", type: "service", line: "offensive", stage: "Won", call: "commit", value: 31000, currency: "SAR", close: -2, owner: "bilal", trigger: ["compliance", "SAMA CSF", 110], next: "Delivery to accept handover packet", due: 1, effort: 15, balls: ["2", "4", "4", "2", "6", "6"], handover: "pending" },
    { key: "d8", acct: "saffron", title: "AEGIS-SHIELD endpoint rollout", type: "product", line: "product", product: "AEGIS-SHIELD", stage: "Won", call: "commit", value: 6100000, close: -5, owner: "bilal", next: "Delivery to accept handover packet", due: 0, balls: ["4", "2", "4", "6", "2", "6"], handover: "pending" },
    { key: "d9", acct: "kestrel", title: "Managed SOC renewal (24×7)", type: "service", line: "soc", stage: "Proposal sent", call: "best", value: 18000000, close: 30, owner: "ayesha", trigger: ["renewal", "Contract expiry", 33], next: "Service-credit offer after SLA breaches", due: 2, balls: ["2", ".", "4", "W", "1", "4"] },
    { key: "d10", acct: "delta", title: "OT/ICS security assessment", type: "service", line: "infra", stage: "Scope sized", call: "best", value: 11500000, close: 55, owner: "bilal", trigger: ["mandate", "NEPRA directive", 150], next: "Site visit to Port Qasim plant", due: 12, effort: 30, balls: ["1", "4", "2", "1", "2", "4"] },
    { key: "d11", acct: "cloudnest", title: "AppSiege CI/CD pilot", type: "product", line: "product", product: "AppSiege", stage: "POC running", call: "best", value: 5200000, close: 35, owner: "ayesha", next: "Mid-POC check-in with engineering", due: 4, balls: ["4", "2", "2", "1", "2", "1"], poc: [["Scans 3 repos in CI under 10 min", true], ["Under 15% false positives on top 50", true], ["Jira integration live", false], ["Developer sign-off from 2 teams", false]], pocEnds: 11 },
    { key: "d12", acct: "bazaar", title: "PCI readiness + e-commerce pentest", type: "service", line: "offensive", stage: "Signal", call: "pipeline", value: 2900000, close: 80, owner: "bilal", trigger: ["compliance", "PCI DSS 4.0", 140], next: "Discovery call booked", due: 6, balls: [".", ".", "1", "1", "2", "4"] },
    { key: "d13", acct: "gulfremit", title: "DarkIntel360 brand monitoring", type: "partner", line: "product", product: "DarkIntel360", stage: "Joint demo / POC", call: "pipeline", value: 64000, currency: "AED", close: 50, owner: "bilal", next: "Joint demo with Falcon IT", due: 8, balls: ["1", "2", "4", ".", "1", "2"], partner: "falcon" },
    { key: "d14", acct: "potohar", title: "SysBastion hardening + audit", type: "product", line: "product", product: "SysBastion", stage: "Demo done", call: "pipeline", value: 3700000, close: 65, owner: "ayesha", next: "Send hardening benchmark report", due: 3, balls: ["1", ".", "1", "2", "4", "2"] },
    { key: "d15", acct: "pothwar", title: "Network security architecture review", type: "service", line: "infra", stage: "Qualified", call: "pipeline", value: 2600000, close: 70, owner: "ayesha", trigger: ["incident", "Ransomware at peer plant", 45], next: "Intro call with plant IT head", due: 2, balls: [".", "1", "1", ".", "2", "1"] },
    { key: "d16", acct: "alwadi", title: "Retest + annual pentest renewal", type: "service", line: "offensive", stage: "Scoping call", call: "best", value: 18500, currency: "USD", close: 28, owner: "bilal", trigger: ["renewal", "Annual pentest", 12], next: "Confirm 2027 scope after retest", due: 5, balls: ["2", "4", "1", "2", ".", "1"] },
    { key: "d17", acct: "margalla", title: "Colosseum cyber range — blue team training", type: "product", line: "product", product: "Colosseum", stage: "Lost", call: "pipeline", value: 7500000, close: -20, owner: "ayesha", next: "", due: 0, balls: ["4", "2", ".", "W", ".", "W"], lost: "Budget moved to core banking upgrade; revisit Q2" },
    { key: "d18", acct: "securegrid", title: "SOC co-delivery registration (Doha bank)", type: "partner", line: "soc", stage: "Registered", call: "pipeline", value: 120000, currency: "USD", close: 90, owner: "bilal", next: "Approve registration and conflict check", due: 1, balls: ["1", ".", ".", ".", ".", "1"], partner: "securegrid" },
    { key: "d19", acct: "potohar", title: "SBP ETGRMF gap assessment", type: "service", line: "grc", stage: "Won", call: "commit", value: 3900000, close: -52, owner: "ayesha", trigger: ["compliance", "SBP ETGRMF", 100], next: "", due: 0, effort: 18, balls: ["1", "4", "2", "4", "2", "6"], handover: "accepted" },
    { key: "d20", acct: "margalla", title: "Internal network + AD pentest", type: "service", line: "offensive", stage: "Won", call: "commit", value: 6800000, close: -40, owner: "ayesha", trigger: ["compliance", "SBP ETGRMF", 74], next: "", due: 0, effort: 20, balls: ["4", "2", "4", "1", "2", "6"], handover: "accepted" },
    { key: "d21", acct: "alwadi", title: "External + web pentest 2026", type: "service", line: "offensive", stage: "Won", call: "commit", value: 16000, currency: "USD", close: -58, owner: "bilal", next: "", due: 0, effort: 12, balls: ["2", "4", "2", "1", "4", "6"], handover: "accepted" },
    { key: "d22", acct: "kestrel", title: "Web portal pentest", type: "service", line: "appdata", stage: "Won", call: "commit", value: 2200000, close: -14, owner: "ayesha", next: "", due: 0, effort: 8, balls: ["1", "2", "4", "2", "2", "6"], handover: "accepted" },
    { key: "d23", acct: "margalla", title: "SOC onboarding — DR site", type: "service", line: "soc", stage: "Won", call: "commit", value: 7500000, close: -33, owner: "ayesha", next: "", due: 0, balls: ["4", "2", "2", "4", "1", "6"], handover: "accepted" },
    { key: "d24", acct: "kohsar", title: "Firewall rule-base review", type: "service", line: "infra", stage: "Won", call: "commit", value: 1600000, close: -45, owner: "ayesha", next: "", due: 0, effort: 6, balls: ["1", "1", "4", "2", "2", "6"], handover: "accepted" },
  ];
  const DL: Record<string, string> = {};
  let n = 138;
  for (const d of dealsSpec) {
    const cur = d.currency ?? "PKR";
    const [row] = await db
      .insert(schema.deals)
      .values({
        ref: `DL-0${n++}`,
        accountId: AC[d.acct],
        title: d.title,
        type: d.type,
        line: d.line,
        product: d.product ?? null,
        stage: d.stage,
        call: d.call,
        value: String(d.value),
        currency: cur,
        fxRate: String(FX[cur]),
        expectedClose: iso(d.close),
        ownerId: U[d.owner],
        closedById: d.stage === "Won" ? U[d.owner] : null,
        sourcedById: d.acct === "nur" || d.acct === "kohsar" ? U.fatima : U[d.owner],
        partnerAccountId: d.partner ? AC[d.partner] : null,
        triggerKind: d.trigger?.[0] ?? null,
        triggerFramework: d.trigger?.[1] ?? null,
        triggerDeadline: d.trigger ? iso(d.trigger[2]) : null,
        nextStep: d.next,
        nextStepDue: d.next ? iso(d.due) : null,
        effortDays: d.effort ? String(d.effort) : null,
        tenderNumber: d.tender?.[0] ?? null,
        tenderPrebid: d.tender ? iso(d.tender[1]) : null,
        tenderSubmission: d.tender ? iso(d.tender[2]) : null,
        tenderBondReturn: d.tender ? iso(d.tender[3]) : null,
        pocCriteria: d.poc ? d.poc.map(([text, met]) => ({ text, met })) : null,
        pocEnds: d.pocEnds !== undefined ? iso(d.pocEnds) : null,
        wonAt: d.stage === "Won" ? day(d.close) : null,
        lostReason: d.lost ?? null,
        handover: d.handover ?? "none",
        handoverDue: d.handover === "pending" ? day(d.close + 3) : null,
        createdAt: day(-60 - Math.floor(rand() * 40)),
      })
      .returning({ id: schema.deals.id });
    DL[d.key] = row.id;

    // Six balls, oldest first, spaced over recent weeks.
    const notes: Record<Ball, string[]> = {
      ".": ["Emailed, no reply", "Left voicemail"],
      "1": ["Short call, interested", "Sent case study", "Answered questions on email"],
      "2": ["Shared draft scope", "Budget holder identified", "Sent revised proposal"],
      "4": ["Meeting held with CISO", "Scoping call done", "Demo delivered"],
      "6": ["PO received", "Proposal accepted"],
      W: ["Gone quiet for a week", "Champion unreachable"],
    };
    for (let i = 0; i < d.balls.length; i++) {
      const b = d.balls[i];
      await db.insert(schema.touches).values({
        accountId: AC[d.acct],
        dealId: row.id,
        kind: b === "4" ? "meeting" : b === "6" ? "po" : b === "." ? "no_reply" : b === "W" ? "note" : "email",
        ball: b,
        note: pick(notes[b]),
        at: day(-(d.balls.length - i) * 4 - Math.floor(rand() * 2)),
        userId: U[d.owner],
      });
    }

    // Stage history for the Wire: walk the pipeline up to the current stage over ~80 days.
    const pipe = PIPELINES[d.type];
    const idx = d.stage === "Lost" ? 3 : Math.max(0, pipe.findIndex((s) => s.stage === d.stage));
    let t = -85 + Math.floor(rand() * 25);
    let prev: string | null = null;
    for (let i = 0; i <= idx; i++) {
      await db.insert(schema.stageEvents).values({ entityType: "deal", entityId: row.id, accountId: AC[d.acct], fromStage: prev, toStage: pipe[i].stage, at: day(t), byId: U[d.owner] });
      prev = pipe[i].stage;
      t += Math.max(2, Math.floor((Math.abs(t) / (idx - i + 1)) * rand()));
      if (t > -1) t = -1;
    }
    if (d.stage === "Lost") {
      await db.insert(schema.stageEvents).values({ entityType: "deal", entityId: row.id, accountId: AC[d.acct], fromStage: prev, toStage: "Lost", at: day(-20), byId: U[d.owner] });
    }
    void dealThread;
  }

  // Handover packets for the two pending wins.
  await db.insert(schema.handovers).values([
    {
      dealId: DL.d7,
      data: { sowRef: "SOW-NB-2026-11", paymentTerms: "50% on start, 50% on report", contractedStart: iso(14), hardDeadline: iso(60), deadlineWhy: "SAMA CSF self-assessment submission", scopeSummary: "iOS + Android banking app, 42 API endpoints, 2 user roles", exclusions: "No DoS, no social engineering", complianceDriver: "SAMA CSF", restrictions: "Testing Sun–Thu 22:00–06:00 KSA only", access: "Test accounts per role, UAT build via TestFlight", authSigner: "Khalid Al Otaibi", retestsIncluded: 1, reportFormat: "Digiinn360 standard + SAMA mapping appendix", readout: true, salesPromises: "Arabic executive summary at no extra cost" },
      submittedById: U.bilal,
      submittedAt: day(-1),
    },
    {
      dealId: DL.d8,
      data: { sowRef: "PO-SAF-7781", paymentTerms: "Annual in advance", contractedStart: iso(7), scopeSummary: "AEGIS-SHIELD on 640 endpoints across 4 warehouses", complianceDriver: "Customer security questionnaire", access: "Remote session to SCCM", authSigner: "Rehan Ali", retestsIncluded: 0, readout: false, salesPromises: "" },
      submittedById: U.bilal,
      submittedAt: day(-4),
    },
  ]);

  // ---------- engagements ----------
  type E = {
    key: string; acct: string; type: EngType; title: string; state: string; lead: string; ws?: number; we?: number; due?: number;
    delivered?: number; retestDays?: number; go?: { signer?: string; date?: number; ips?: string; wl?: boolean; vault?: string; emergency?: string };
    contractEnd?: number; goLive?: number; scope?: [string, string, number, boolean][]; team: [string, "lead" | "support" | "analyst", number, number, number][];
    findings?: [string, string, "critical" | "high" | "medium" | "low", "open" | "fixed" | "risk_accepted" | "retest_failed", number][];
    soc?: [string, boolean][];
  };
  const engSpec: E[] = [
    {
      key: "e1", acct: "alwadi", type: "pentest", title: "External + web pentest 2026", state: "Retest window", lead: "hamza", ws: -50, we: -38, due: -30, delivered: -30, retestDays: 39,
      go: { signer: "Salim Al Busaidi", date: -55, ips: "203.0.113.10, 203.0.113.11", wl: true, vault: "Vault: AW-2026 (Bitwarden org)", emergency: "Salim Al Busaidi" },
      scope: [["URL", "Customer remittance portal", 1, true], ["IP range", "External /28", 16, true], ["URL", "Legacy SWIFT gateway", 1, false]],
      team: [["hamza", "lead", -50, -30, 5], ["zainab", "support", -50, -38, 5]],
      findings: [["AW-01", "SQL injection in beneficiary search", "critical", "open", -30], ["AW-02", "Weak TLS on gateway", "medium", "fixed", -30], ["AW-03", "IDOR on transaction receipts", "high", "retest_failed", -30], ["AW-04", "Verbose error messages", "low", "fixed", -30]],
    },
    {
      key: "e2", acct: "margalla", type: "pentest", title: "Internal network + AD pentest", state: "Testing live", lead: "sana", ws: -3, we: 6, due: 16,
      go: { signer: "Imran Shah", date: -9, ips: "198.51.100.24", wl: true, vault: "Vault: MCB-INT (Bitwarden org)", emergency: "Nadia Khan" },
      scope: [["AD domain", "corp.margalla.example", 1, true], ["IP range", "Branch VLANs", 1200, true], ["Hosts", "Core banking servers", 14, false]],
      team: [["sana", "lead", -3, 6, 5], ["hamza", "support", -3, 6, 3]],
    },
    {
      key: "e3", acct: "northbay", type: "pentest", title: "Mobile + API pentest (SAMA CSF)", state: "Handover received", lead: "zainab", ws: 14, we: 24, due: 32,
      go: { signer: "Khalid Al Otaibi" },
      scope: [["Mobile app", "iOS banking app", 1, true], ["Mobile app", "Android banking app", 1, true], ["API", "Mobile API endpoints", 42, true]],
      team: [["zainab", "lead", 14, 24, 5], ["hamza", "support", 17, 24, 2]],
    },
    {
      key: "e4", acct: "kohsar", type: "licence", title: "ShadowAD — 1,500 seats", state: "Expiring", lead: "fatima", contractEnd: 21, team: [],
    },
    {
      key: "e5", acct: "kestrel", type: "soc", title: "Managed SOC 24×7", state: "At risk", lead: "usman", goLive: -300, contractEnd: 33,
      team: [["usman", "analyst", -300, 60, 2.5]],
      soc: [["Firewall + VPN logs", true], ["AD + Windows events", true], ["Core insurance app logs", false], ["Escalation matrix signed", true], ["Monthly review cadence", true]],
    },
    {
      key: "e6", acct: "nur", type: "pentest", title: "Patient portal pentest 2025", state: "Closed", lead: "hamza", ws: -345, we: -335, delivered: -330, team: [],
      findings: [["ND-01", "Broken access control on lab reports", "high", "open", -330], ["ND-02", "Stored XSS in feedback form", "high", "open", -330], ["ND-03", "Missing rate limit on OTP", "medium", "fixed", -330]],
    },
    {
      key: "e7", acct: "potohar", type: "grc", title: "SBP ETGRMF gap assessment", state: "Fieldwork", lead: "fatima", ws: -12, we: 10, due: 20,
      team: [["fatima", "lead", -12, 20, 3]],
    },
    {
      key: "e8", acct: "saffron", type: "licence", title: "AEGIS-SHIELD — 640 endpoints", state: "Ordered", lead: "usman", contractEnd: 365, team: [["usman", "analyst", 7, 21, 1]],
    },
    {
      key: "e9", acct: "margalla", type: "soc", title: "SOC onboarding — DR site", state: "Log integration", lead: "usman", goLive: 25, contractEnd: 390,
      team: [["usman", "analyst", -10, 30, 1.5]],
      soc: [["Firewall + VPN logs", true], ["AD + Windows events", false], ["Core banking app logs", false], ["Escalation matrix signed", true], ["Use cases enabled (24)", false]],
    },
    {
      key: "e10", acct: "kestrel", type: "pentest", title: "Web portal pentest", state: "Scheduled", lead: "zainab", ws: 8, we: 13, due: 20,
      go: { signer: "Asad Mehmood", date: -2, ips: "198.51.100.24", wl: false },
      scope: [["URL", "Policyholder portal", 1, true], ["URL", "Agent portal", 1, true]],
      team: [["zainab", "lead", 8, 13, 5]],
    },
  ];
  const contactByName = new Map(insertedContacts.map((c) => [c.name, c.id]));
  let en = 27;
  for (const e of engSpec) {
    const [row] = await db
      .insert(schema.engagements)
      .values({
        ref: `EN-00${en++}`,
        accountId: AC[e.acct],
        dealId: ({ e1: DL.d21, e2: DL.d20, e3: DL.d7, e7: DL.d19, e8: DL.d8, e9: DL.d23, e10: DL.d22 } as Record<string, string | undefined>)[e.key] ?? null,
        type: e.type,
        title: e.title,
        state: e.state,
        leadUserId: U[e.lead],
        windowStart: e.ws !== undefined ? iso(e.ws) : null,
        windowEnd: e.we !== undefined ? iso(e.we) : null,
        reportDue: e.due !== undefined ? iso(e.due) : null,
        deliveredAt: e.delivered !== undefined ? iso(e.delivered) : null,
        retestWindowDays: e.retestDays ?? 60,
        environment: e.type === "pentest" ? "Production" : null,
        approach: e.type === "pentest" ? "Grey box" : null,
        methodology: e.type === "pentest" ? "OWASP WSTG + PTES" : e.type === "grc" ? "SBP ETGRMF control set" : null,
        scope: (e.scope ?? []).map(([type, label, count, inScope]) => ({ type, label, count, inScope })),
        authSigner: e.go?.signer ?? null,
        authDate: e.go?.date !== undefined ? iso(e.go.date) : null,
        sourceIps: e.go?.ips ?? null,
        whitelistConfirmed: e.go?.wl ?? false,
        credsInVault: e.go?.vault ?? null,
        emergencyContactId: e.go?.emergency ? contactByName.get(e.go.emergency) ?? null : null,
        qaReviewer: e.delivered !== undefined ? "Sana Javed" : null,
        signoffDate: e.delivered !== undefined ? iso(e.delivered - 1) : null,
        passwordSeparate: e.delivered !== undefined,
        reportRef: e.delivered !== undefined ? "Reporting tool › " + e.acct.toUpperCase() + "-2026" : null,
        goLive: e.goLive !== undefined ? iso(e.goLive) : null,
        contractEnd: e.contractEnd !== undefined ? iso(e.contractEnd) : null,
        socChecklist: e.soc ? e.soc.map(([item, done]) => ({ item, done })) : null,
      })
      .returning({ id: schema.engagements.id });
    for (const [who, role, s, en2, dpw] of e.team) {
      await db.insert(schema.assignments).values({ engagementId: row.id, userId: U[who], role, startDate: iso(s), endDate: iso(en2), daysPerWeek: String(dpw) });
    }
    for (const [code, title, severity, status, at] of e.findings ?? []) {
      await db.insert(schema.findings).values({ engagementId: row.id, code, title, severity, status, reportedAt: iso(at), closedAt: status === "fixed" ? iso(at + 20) : null });
    }
    // Lifecycle history for the Wire.
    const life = LIFECYCLES[e.type];
    const idx = Math.max(0, life.findIndex((s) => s.state === e.state));
    let t = -75 + Math.floor(rand() * 20);
    let prev: string | null = null;
    for (let i = 0; i <= idx; i++) {
      await db.insert(schema.stageEvents).values({ entityType: "engagement", entityId: row.id, accountId: AC[e.acct], fromStage: prev, toStage: life[i].state, at: day(Math.min(-1, t)), byId: U[e.lead] });
      prev = life[i].state;
      t += 3 + Math.floor(rand() * 6);
    }
    void engThread;
  }

  // ---------- website leads ----------
  type L = Partial<typeof schema.leads.$inferInsert> & { kind: "inquiry" | "demo" | "partner"; email: string; hoursAgo: number; touchedAfterH?: number };
  const leadSpec: L[] = [
    { kind: "demo", name: "Yousuf Rahman", email: "yousuf@hilalbank.example", company: "Hilal Islamic Bank", country: "UAE", product: "ShadowAD", message: "We'd like a demo of ShadowAD for our AD estate (~4,000 users). Our audit is in March.", sourcePage: "/shadowad/", hoursAgo: 3 },
    { kind: "inquiry", name: "Ahsan Tariq", email: "ahsan@fastcart.example", company: "FastCart", country: "Pakistan", interest: "Web application penetration testing", message: "Marketplace app, 2 web apps and a mobile app. Need a pentest before our Series A due diligence.", sourcePage: "/services/", hoursAgo: 7 },
    { kind: "partner", name: "Layla Haddad", email: "layla@cedarsec.example", company: "Cedar Security Partners", country: "Lebanon", partnerType: "msp", website: "cedarsec.example", message: "MSSP covering Levant banks, interested in DarkIntel360 and SOC co-delivery.", sourcePage: "/partners/", hoursAgo: 26 },
    { kind: "inquiry", name: "Maryam Siddiqui", email: "maryam@edutrack.example", company: "EduTrack", country: "Pakistan", interest: "ISO 27001", message: "Need ISO 27001 certification support for a university client contract.", sourcePage: "/services/", hoursAgo: 30, touchedAfterH: 2 },
    { kind: "demo", name: "Faisal Al Mansoori", email: "faisal@dunesenergy.example", company: "Dunes Energy", country: "UAE", product: "Colosseum", message: "Cyber range training for our SOC team of 12.", sourcePage: "/colosseum/", hoursAgo: 52 },
    { kind: "inquiry", name: "", email: "it@rawalmotors.example", company: "Rawal Motors", country: "Pakistan", interest: "Managed SOC", message: "Price for 24x7 monitoring of ~300 endpoints?", sourcePage: "/services/", hoursAgo: 75 },
    { kind: "demo", name: "Kamran Javed", email: "kamran@payfast-demo.example", company: "PayLink PK", country: "Pakistan", product: "AppSiege", message: "Looking for SAST in our GitLab pipelines.", sourcePage: "/appsiege/", hoursAgo: 120, touchedAfterH: 1, status: "contacted" },
    { kind: "inquiry", name: "Win a prize!!!", email: "promo@spam.example", company: "", country: "", message: "Click here for SEO services", sourcePage: "/contact/", hoursAgo: 9, status: "spam" },
    { kind: "inquiry", name: "Sara Nadeem", email: "sara@greenvalley.example", company: "Green Valley Hospitals", country: "Pakistan", interest: "Network security", message: "Ransomware scare last month. Want an assessment of our hospital network.", sourcePage: "/services/", hoursAgo: 200, touchedAfterH: 5, status: "qualified" },
  ];
  for (const l of leadSpec) {
    const { hoursAgo, touchedAfterH, ...v } = l;
    const received = new Date(now - hoursAgo * 3600_000);
    await db.insert(schema.leads).values({
      ...v,
      status: v.status ?? (touchedAfterH !== undefined ? "contacted" : "new"),
      receivedAt: received,
      firstTouchAt: touchedAfterH !== undefined ? new Date(received.getTime() + touchedAfterH * 3600_000) : null,
      ownerId: v.kind === "partner" || v.country === "UAE" ? U.bilal : U.ayesha,
    } as typeof schema.leads.$inferInsert);
  }

  await client.close();

  const out = path.join(root, ".data", "FIRST-LOGIN.txt");
  writeFileSync(
    out,
    [
      "Digiinn360 CRM — local demo accounts (synthetic people, local database only).",
      "Each account enrols an authenticator app (TOTP) at first sign-in.",
      "Re-running `npm run seed` wipes the local database and issues new passwords.",
      "",
      ...creds,
      "",
    ].join("\n"),
    { mode: 0o600 },
  );
  console.log(`Seeded ${people.length} users, ${acc.length} accounts, ${dealsSpec.length} deals, ${engSpec.length} engagements, ${leadSpec.length} leads.`);
  console.log(`Sign-in details: ${out}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
