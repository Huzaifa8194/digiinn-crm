"use client";

import { useEffect, useRef, useState } from "react";

type S = {
  newClient: boolean;
  client: string;
  person: string | null;
  deal: string;
  owner: string;
  next: string;
  due: string;
};

const txt = (form: HTMLFormElement, name: string) => {
  const v = new FormData(form).get(name);
  return typeof v === "string" ? v.trim() : "";
};
const optionText = (form: HTMLFormElement, name: string) => {
  const el = form.elements.namedItem(name);
  if (!(el instanceof HTMLSelectElement) || !el.value) return "";
  return (el.selectedOptions[0]?.textContent ?? "").replace(/\s*\((you|prospect|client|partner)\)\s*$/i, "").trim();
};

function read(form: HTMLFormElement): S {
  const newClient = txt(form, "accountMode") !== "existing";
  const addContact = (form.elements.namedItem("addContact") as HTMLInputElement | null)?.checked ?? false;
  const dueRaw = txt(form, "nextStepDue");
  return {
    newClient,
    client: newClient ? txt(form, "accountName") : optionText(form, "accountId"),
    person: addContact ? txt(form, "contactName") || txt(form, "contactEmail") : null,
    deal: txt(form, "title"),
    owner: optionText(form, "ownerId"),
    next: txt(form, "nextStep"),
    due: dueRaw ? new Date(dueRaw + "T12:00:00+05:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }) : "",
  };
}

const q = (s: string, fallback: string) => (s ? <b>“{s}”</b> : <span className="sum-missing">{fallback}</span>);

/**
 * Lives inside the confirm dialog of the convert form and repeats back, in plain words,
 * exactly what pressing "Yes" will create, using what was typed in the form.
 */
export function ConvertSummary() {
  const ref = useRef<HTMLDivElement>(null);
  const [s, setS] = useState<S | null>(null);
  useEffect(() => {
    const form = ref.current?.closest("form");
    if (!form) return;
    const update = () => setS(read(form));
    const raf = requestAnimationFrame(update);
    form.addEventListener("input", update);
    form.addEventListener("change", update);
    return () => {
      cancelAnimationFrame(raf);
      form.removeEventListener("input", update);
      form.removeEventListener("change", update);
    };
  }, []);

  return (
    <div ref={ref}>
      {s && (
        <>
          <p>Pressing “Yes” will:</p>
          <ul className="sum-list">
            <li>
              {s.newClient ? (
                <>Add a new client {q(s.client, "(no name yet: fill in step 1)")}</>
              ) : (
                <>Put the deal on {q(s.client, "(no client chosen yet: pick one in step 1)")}, a client we already have</>
              )}
            </li>
            {s.person !== null && <li>Save a person {q(s.person, "(no name or email yet: fill in step 2)")} at that client</li>}
            <li>
              Create a deal {q(s.deal, "(no name yet: fill in step 3)")}
              {s.owner ? `, looked after by ${s.owner}` : ""}
            </li>
            <li>
              Set the next step {q(s.next, "(not written yet: fill in step 4)")}
              {s.due ? `, due ${s.due}` : ""}
            </li>
            <li>Mark this enquiry as “Turned into a deal” and move its history onto the deal</li>
          </ul>
          <p className="small mute" style={{ marginTop: 8 }}>
            There&apos;s no one-click undo, but you can edit or close the deal afterwards.
          </p>
        </>
      )}
    </div>
  );
}
