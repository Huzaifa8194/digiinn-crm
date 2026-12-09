import { redirect } from "next/navigation";
import { verifyAction } from "@/lib/auth/actions";
import { getSession } from "@/lib/auth/session";
import { CodeForm } from "@/components/auth-forms";

export const metadata = { title: "Code from your phone" };

export default async function VerifyPage() {
  const s = await getSession();
  if (!s) redirect("/login");
  if (!s.user.totpEnabled) redirect("/enroll");
  if (s.mfaPassed) redirect("/pipeline");
  return (
    <>
      <ol className="auth-steps" aria-label="Signing in takes two steps">
        <li className="done">Email and password</li>
        <li className="now">Code from your phone</li>
      </ol>
      <h2>Type the code from your phone</h2>
      <p className="hint">
        Open your authenticator app (for example Google Authenticator) and find <b>Digiinn360 CRM</b>. Type the 6 numbers you see. They
        change every 30 seconds, so use the newest one.
      </p>
      <CodeForm action={verifyAction} cta="Sign in" allowRecovery />
      <div className="auth-help">
        <b>Lost your phone?</b>
        <span>Type one of the backup codes you saved when you set up (they look like ABCDE-12345). No backup codes? Ask an admin to reset your access.</span>
      </div>
    </>
  );
}
