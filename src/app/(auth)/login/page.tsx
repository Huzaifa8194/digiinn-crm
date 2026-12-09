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
      <ol className="auth-steps" aria-label="Signing in takes two steps">
        <li className="now">Email and password</li>
        <li>Code from your phone</li>
      </ol>
      <h2>Sign in</h2>
      <p className="hint">Use the work email and password your admin gave you. Next, you&apos;ll type a 6-digit code from your phone.</p>
      <LoginForm action={loginAction} />
      <div className="auth-help">
        <b>Trouble signing in?</b>
        <span>Forgot your password or lost your phone? Ask an admin to reset your access. We never send passwords by email, so ignore any email that asks for yours.</span>
      </div>
    </>
  );
}
