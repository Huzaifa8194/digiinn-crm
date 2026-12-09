"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight } from "@phosphor-icons/react";
import { Illo, type IlloName } from "./illustrations";

const KEY = "dg-tour-done";
export const REPLAY_EVENT = "dg-replay-tour";

type Slide = { art: IlloName; title: string; body: string; who?: string };

function slides(name: string, role: string): Slide[] {
  return [
    {
      art: "welcome",
      title: `Welcome, ${name}`,
      body: "This is our CRM: one shared notebook of every company we talk to, what we promised them, and what happens next. Nothing here is complicated. This tour takes about a minute.",
    },
    {
      art: "inbox",
      title: "1. Someone gets in touch",
      body: "When a company fills in a form on digiinn360.com, it lands in New enquiries. A clock shows how long they've been waiting for a reply, so nobody is forgotten.",
      who: "Sales replies",
    },
    {
      art: "handshake",
      title: "2. We agree the work",
      body: "An enquiry becomes a deal. A deal moves step by step: first chat, scope, proposal, signed. Each step and each call or email is recorded, so anyone can see where it stands.",
      who: "Sales moves deals along",
    },
    {
      art: "handover",
      title: "3. Sales hands over to Delivery",
      body: "When the client signs, sales fills in a short handover form: what we sold, by when, and anything promised. Delivery reads it and presses Accept. Then the project begins.",
      who: "Delivery accepts",
    },
    {
      art: "shield",
      title: "4. We do the work, safely",
      body: "Before testing a client's systems, four safety checks must be ticked: signed permission, our addresses approved, logins stored safely, an emergency contact. The CRM won't start testing until they're green.",
      who: "Delivery runs the project",
    },
    {
      art: "renew",
      title: "5. Report, re-check, renew",
      body: "We send the report, re-check fixes, and when the contract nears its end the Renewals page reminds us to offer the next round. Then the circle starts again.",
      who: role === "sales" ? "You'll get the renewal" : "Account managers follow up",
    },
    {
      art: "lock",
      title: "You can't break anything by looking",
      body: "Every change is recorded. Risky actions always ask you first and say exactly what will happen. Words with a dotted line explain themselves when you tap them, and every page has a 'How this page works' card.",
    },
  ];
}

export function WelcomeTour({ name, role }: { name: string; role: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [i, setI] = useState(0);
  const all = slides(name || "there", role);
  const s = all[i];
  const last = i === all.length - 1;

  useEffect(() => {
    const open = () => {
      setI(0);
      ref.current?.showModal();
    };
    let done = false;
    try {
      done = localStorage.getItem(KEY) === "1";
    } catch {}
    if (!done) open();
    window.addEventListener(REPLAY_EVENT, open);
    return () => window.removeEventListener(REPLAY_EVENT, open);
  }, []);

  const finish = () => {
    try {
      localStorage.setItem(KEY, "1");
    } catch {}
    ref.current?.close();
  };

  return (
    <dialog ref={ref} className="sheet tour" aria-labelledby="tour-title" onCancel={finish}>
      <div className="tour-art">
        <Illo name={s.art} size={260} />
      </div>
      <div className="tour-body">
        <div className="tour-dots" aria-label={`Step ${i + 1} of ${all.length}`}>
          {all.map((_, n) => (
            <i key={n} className={n === i ? "on" : n < i ? "done" : ""} />
          ))}
        </div>
        <h2 id="tour-title">{s.title}</h2>
        <p>{s.body}</p>
        {s.who && <span className="tour-who">{s.who}</span>}
        <div className="tour-actions">
          {i > 0 ? (
            <button type="button" className="btn" onClick={() => setI(i - 1)}>
              <ArrowLeft size={16} aria-hidden /> Back
            </button>
          ) : (
            <button type="button" className="btn ghost" onClick={finish}>
              Skip the tour
            </button>
          )}
          {last ? (
            <button type="button" className="btn primary" onClick={finish} autoFocus>
              Start using the CRM
            </button>
          ) : (
            <button type="button" className="btn primary" onClick={() => setI(i + 1)} autoFocus>
              Next <ArrowRight size={16} aria-hidden />
            </button>
          )}
        </div>
        {last && (
          <p className="tour-foot">
            You can replay this any time from <Link href="/guide" onClick={finish}>How the CRM works</Link> in the menu.
          </p>
        )}
      </div>
    </dialog>
  );
}

/** Button that re-opens the welcome tour (used on the guide page). */
export function ReplayTourButton() {
  return (
    <button type="button" className="btn" onClick={() => window.dispatchEvent(new Event(REPLAY_EVENT))}>
      Replay the welcome tour
    </button>
  );
}
