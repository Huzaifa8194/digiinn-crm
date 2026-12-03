import { redirect } from "next/navigation";
import { verifyAction } from "@/lib/auth/actions";
import { getSession } from "@/lib/auth/session";
import { CodeForm } from "@/components/auth-forms";

export const metadata = { title: "Two-factor check" };

export default async function VerifyPage() {
  const s = await getSession();
  if (!s) redirect("/login");
  if (!s.user.totpEnabled) redirect("/enroll");
  if (s.mfaPassed) redirect("/pipeline");
  return (
    <>
      <h2>Enter your code</h2>
      <p className="hint">
        Open your authenticator app and enter the 6-digit code for <b>Digiinn360 CRM</b> ({s.user.email}). Lost your phone? Use one of your
        recovery codes instead.
      </p>
      <CodeForm action={verifyAction} cta="Verify" allowRecovery />
    </>
  );
}
