import { redirect } from "next/navigation";
import { stepUpAction } from "@/lib/auth/actions";
import { getSession } from "@/lib/auth/session";
import { CodeForm } from "@/components/auth-forms";

export const metadata = { title: "Confirm it's you" };

export default async function StepUpPage({ searchParams }: { searchParams: Promise<{ next?: string; why?: string }> }) {
  const s = await getSession();
  if (!s?.mfaPassed) redirect("/login");
  const { next = "/pipeline", why } = await searchParams;
  const safeNext = next.startsWith("/") && !next.startsWith("//") ? next : "/pipeline";
  return (
    <>
      <h2>Confirm it&apos;s you</h2>
      <p className="hint">
        {why ? `${why} needs` : "This needs"} a fresh code from your authenticator app. It stays confirmed for 10 minutes.
      </p>
      <CodeForm action={stepUpAction} cta="Confirm" next={safeNext} />
    </>
  );
}
