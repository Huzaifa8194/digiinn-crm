import { redirect } from "next/navigation";
import { stepUpAction } from "@/lib/auth/actions";
import { getSession } from "@/lib/auth/session";
import { CodeForm } from "@/components/auth-forms";
import { Illo } from "@/components/illustrations";

export const metadata = { title: "Confirm it's you" };

export default async function StepUpPage({ searchParams }: { searchParams: Promise<{ next?: string; why?: string }> }) {
  const s = await getSession();
  if (!s?.mfaPassed) redirect("/login");
  const { next = "/pipeline", why } = await searchParams;
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/pipeline";
  return (
    <>
      <Illo name="lock" size={120} />
      <h2>Confirm it&apos;s you</h2>
      <p className="hint">
        {why ? <><b>{why.slice(0, 80)}</b> is a sensitive action. </> : "This is a sensitive action. "}
        Type a fresh code from your phone so we know it&apos;s really you and not someone at your unlocked computer. You won&apos;t be asked
        again for 10 minutes.
      </p>
      <CodeForm action={stepUpAction} cta="Confirm and continue" next={safeNext} />
      <p className="hint" style={{ marginTop: 14 }}>
        Changed your mind? <a href={safeNext} style={{ color: "var(--green)", textDecoration: "underline" }}>Go back without doing it</a>.
      </p>
    </>
  );
}
