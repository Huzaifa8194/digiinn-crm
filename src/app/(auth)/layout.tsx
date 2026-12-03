import { Wordmark } from "@/components/shell";

export const dynamic = "force-dynamic";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <section className="auth-side">
        <div className="brand">
          <Wordmark />
        </div>
        <div>
          <h1>Every client is a chase.</h1>
          <p>Lead to renewal on one scorecard. Signed-in staff only; every sign-in, export and override is recorded.</p>
        </div>
        <Pitch />
      </section>
      <section className="auth-card">{children}</section>
    </div>
  );
}

/** The pitch from above: the one illustration this world gets. */
function Pitch() {
  return (
    <svg viewBox="0 0 520 120" width="100%" style={{ maxWidth: 520, opacity: 0.9 }} aria-hidden>
      <ellipse cx="260" cy="60" rx="250" ry="56" fill="none" stroke="#0e6a33" strokeWidth="18" />
      <ellipse cx="260" cy="60" rx="250" ry="56" fill="none" stroke="#fff" strokeOpacity=".5" strokeDasharray="2 6" />
      <rect x="200" y="50" width="120" height="20" fill="#cdbf8f" opacity=".9" />
      <g fill="#FFC629">
        <rect x="206" y="52" width="2" height="16" />
        <rect x="210" y="52" width="2" height="16" />
        <rect x="214" y="52" width="2" height="16" />
        <rect x="304" y="52" width="2" height="16" />
        <rect x="308" y="52" width="2" height="16" />
        <rect x="312" y="52" width="2" height="16" />
      </g>
    </svg>
  );
}
