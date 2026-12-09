import Link from "next/link";
import { requireUser } from "@/lib/auth/session";
import { GLOSSARY } from "@/lib/glossary";
import { Illo, type IlloName } from "@/components/illustrations";
import { ReplayTourButton } from "@/components/welcome-tour";
import "./guide.css";

export const metadata = { title: "How the CRM works" };

const JOURNEY: { art: IlloName; step: string; title: string; text: string; who: string; href: string; page: string }[] = [
  {
    art: "inbox",
    step: "1",
    title: "Someone gets in touch",
    text: "A company fills in a form on our website. It arrives in New enquiries with a clock showing how long they've waited for a reply.",
    who: "Sales",
    href: "/leads",
    page: "New enquiries",
  },
  {
    art: "handshake",
    step: "2",
    title: "We agree the work",
    text: "The enquiry becomes a deal. It moves step by step (first chat, scope, proposal, signed) and every call or email is noted.",
    who: "Sales",
    href: "/pipeline",
    page: "Deals",
  },
  {
    art: "handover",
    step: "3",
    title: "Sales hands over to Delivery",
    text: "When the client signs, sales fills in a short handover form. Delivery reads it and presses Accept, which opens the project.",
    who: "Sales → Delivery",
    href: "/pipeline",
    page: "Deals",
  },
  {
    art: "shield",
    step: "4",
    title: "We do the work, safely",
    text: "Before any testing, four safety checks must be green. The project then moves through testing, report and quality check.",
    who: "Delivery",
    href: "/engagements",
    page: "Projects",
  },
  {
    art: "report",
    step: "5",
    title: "Report and re-check",
    text: "We send the report, then re-check the client's fixes inside the agreed window. Open problems show how many days they've been open.",
    who: "Delivery",
    href: "/engagements",
    page: "Projects",
  },
  {
    art: "renew",
    step: "6",
    title: "Renew and start again",
    text: "When a contract, licence or the client's audit is coming up, Renewals flags it so we offer the next round on time.",
    who: "Account managers & sales",
    href: "/radar",
    page: "Renewals",
  },
];

const ROLES = [
  {
    art: "handshake" as IlloName,
    role: "sales",
    title: "If you're in Sales",
    items: ["Reply to New enquiries before the clock turns red", "Keep each deal's next step and date up to date", "Fill in the handover form when a deal is signed"],
  },
  {
    art: "shield" as IlloName,
    role: "delivery",
    title: "If you're in Delivery",
    items: ["Accept or send back handovers within 3 working days", "Tick the four safety checks before testing", "Log findings and re-checks on the project page"],
  },
  {
    art: "people" as IlloName,
    role: "admin",
    title: "If you're an Admin",
    items: ["Add people and set what they can see", "Watch the Security log for anything unusual", "Approve exceptions (always with a written reason)"],
  },
];

export default async function GuidePage() {
  const user = await requireUser();
  return (
    <div className="guide">
      <section className="guide-hero">
        <div>
          <h1>How the CRM works</h1>
          <p>
            A CRM is a shared notebook of every company we talk to: what they asked, what we sold, what we&apos;re doing for them and what
            happens next. Everyone sees the same picture, so nothing falls through the cracks.
          </p>
          <div className="row" style={{ marginTop: 16 }}>
            <ReplayTourButton />
            <Link className="btn primary" href="/today">
              Go to my to-do list
            </Link>
          </div>
        </div>
        <Illo name="journey" size={300} />
      </section>

      <h2 className="guide-h">The journey of a client, in six steps</h2>
      <ol className="journey">
        {JOURNEY.map((j) => (
          <li key={j.step}>
            <span className="journey-n" aria-hidden>
              {j.step}
            </span>
            <Illo name={j.art} size={150} decorative />
            <h3>{j.title}</h3>
            <p>{j.text}</p>
            <div className="journey-foot">
              <span className="tour-who">{j.who}</span>
              <Link href={j.href}>Open {j.page} →</Link>
            </div>
          </li>
        ))}
      </ol>

      <h2 className="guide-h">Who does what</h2>
      <div className="roles">
        {ROLES.map((r) => (
          <section key={r.role} className={`role-card${user.role === r.role ? " mine" : ""}`}>
            {user.role === r.role && <span className="role-you">That&apos;s you</span>}
            <Illo name={r.art} size={110} decorative />
            <h3>{r.title}</h3>
            <ul>
              {r.items.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      <section className="safety">
        <Illo name="lock" size={170} />
        <div>
          <h2 className="guide-h" style={{ marginTop: 0 }}>
            How the CRM keeps you (and clients) safe
          </h2>
          <ul>
            <li>
              <b>You can&apos;t break anything by looking.</b> Reading pages never changes data.
            </li>
            <li>
              <b>Risky actions ask first.</b> Before anything hard to undo, a box explains exactly what will happen, and you choose.
            </li>
            <li>
              <b>Everything is recorded.</b> A permanent activity record shows who changed what and when. Nobody can edit it.
            </li>
            <li>
              <b>You only see what your job needs.</b> Sales doesn&apos;t see security findings; delivery sees only their own projects.
            </li>
            <li>
              <b>Your sign-in is protected</b> by a code from your phone. If you lose your phone, ask an admin to reset your access.
            </li>
            <li>
              <b>Never type passwords or client logins into the CRM.</b> Only write where they&apos;re kept (e.g. &quot;in the team vault&quot;).
            </li>
          </ul>
        </div>
      </section>

      <h2 className="guide-h">Words you&apos;ll see</h2>
      <dl className="glossary">
        {Object.values(GLOSSARY).map((g) => (
          <div key={g.word}>
            <dt>{g.word}</dt>
            <dd>{g.plain}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
