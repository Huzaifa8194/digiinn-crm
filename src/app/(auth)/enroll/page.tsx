import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { confirmEnrolment, startEnrolment } from "@/lib/auth/actions";
import { getSession } from "@/lib/auth/session";
import { EnrolForm } from "@/components/auth-forms";

export const metadata = { title: "Set up phone sign-in" };

/**
 * The page keeps the same element structure before and after enrolment, so when the
 * confirm action refreshes the route, EnrolForm keeps its state and the one-time
 * backup codes stay on screen instead of being lost to a redirect.
 */
export default async function EnrolPage() {
  const s = await getSession();
  if (!s) redirect("/login");
  if (s.user.totpEnabled && !s.mfaPassed) redirect("/login/verify");
  const done = s.user.totpEnabled && s.mfaPassed;

  let qr: { svg: string; secret: string } | null = null;
  if (!done) {
    const e = await startEnrolment();
    if (!e) redirect("/login");
    qr = {
      svg: await QRCode.toString(e.uri, { type: "svg", margin: 1, color: { dark: "#0C1210", light: "#FFFFFF" } }),
      secret: new URL(e.uri).searchParams.get("secret") ?? "",
    };
  }

  return (
    <>
      <h2>{done ? "Phone sign-in is on" : "Set up phone sign-in"}</h2>
      <p className="hint">
        {done
          ? "Your account is protected by a code from your phone."
          : "To keep client information safe, everyone signs in with their password plus a 6-digit code from their phone. It takes about two minutes, once."}
      </p>
      <div className="enrol-steps" style={{ marginTop: qr ? 16 : 0 }}>
        {qr && (
          <>
            <div className="enrol-step">
              <b>Step 1 · Get an authenticator app</b>
              <span>
                On your phone, install <b>Google Authenticator</b> or <b>Microsoft Authenticator</b> from the App Store or Play Store (free). Already
                have one? Skip this.
              </span>
            </div>
            <div className="enrol-step">
              <b>Step 2 · Scan this square with the app</b>
              <span>In the app, tap “+” or “Add account”, then “Scan QR code”, and point your phone at this square.</span>
              <div className="enrol-qr">
                <div className="qr" dangerouslySetInnerHTML={{ __html: qr.svg }} role="img" aria-label="QR code for your authenticator app" />
                <div className="small mute" style={{ maxWidth: 200 }}>
                  Can&apos;t scan? Choose “Enter a setup key” in the app and type:
                  <code className="num" style={{ display: "block", color: "var(--ink)", fontSize: 15, marginTop: 6, wordBreak: "break-all", letterSpacing: "0.08em" }}>
                    {qr.secret.replace(/(.{4})/g, "$1 ").trim()}
                  </code>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
      <EnrolForm action={confirmEnrolment} done={done} />
    </>
  );
}
