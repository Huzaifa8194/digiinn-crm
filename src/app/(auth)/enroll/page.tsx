import { redirect } from "next/navigation";
import QRCode from "qrcode";
import { confirmEnrolment, startEnrolment } from "@/lib/auth/actions";
import { getSession } from "@/lib/auth/session";
import { EnrolForm } from "@/components/auth-forms";

export const metadata = { title: "Set up two-factor" };

/**
 * The page keeps the same element structure before and after enrolment, so when the
 * confirm action refreshes the route, EnrolForm keeps its state and the one-time
 * recovery codes stay on screen instead of being lost to a redirect.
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
      <h2>{done ? "Two-factor is on" : "Set up two-factor"}</h2>
      <p className="hint">
        {done
          ? "Your account is protected by your authenticator app."
          : "Every account needs an authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Authy). Scan this code with it, then enter the 6-digit code it shows."}
      </p>
      <div style={{ display: "flex", gap: 18, alignItems: "center", marginTop: qr ? 18 : 0, flexWrap: "wrap" }}>
        {qr && (
          <>
            <div
              style={{ width: 168, height: 168, background: "#fff", border: "1px solid var(--rule)", borderRadius: 4, padding: 6 }}
              dangerouslySetInnerHTML={{ __html: qr.svg }}
              role="img"
              aria-label="QR code for your authenticator app"
            />
            <div className="small mute" style={{ maxWidth: 200 }}>
              Can&apos;t scan? Enter this key by hand:
              <code className="num" style={{ display: "block", color: "var(--ink)", fontSize: 15, marginTop: 6, wordBreak: "break-all", letterSpacing: "0.08em" }}>
                {qr.secret.replace(/(.{4})/g, "$1 ").trim()}
              </code>
            </div>
          </>
        )}
      </div>
      <EnrolForm action={confirmEnrolment} done={done} />
    </>
  );
}
