import { redirect } from "next/navigation";
import { loginAction } from "@/lib/auth/actions";
import { getSession } from "@/lib/auth/session";
import { LoginForm } from "@/components/auth-forms";

export const metadata = { title: "Sign in" };

export default async function LoginPage() {
  const s = await getSession();
  if (s?.mfaPassed) redirect("/pipeline");
  return (
    <>
      <h2>Sign in</h2>
      <p className="hint">Use your Digiinn360 account. You&apos;ll confirm with your authenticator app next.</p>
      <LoginForm action={loginAction} />
      <p className="hint" style={{ marginTop: 22 }}>
        Locked out or lost your phone? Ask an admin to reset your access. Password resets are never sent by email.
      </p>
    </>
  );
}
