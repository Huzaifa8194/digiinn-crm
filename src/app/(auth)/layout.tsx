import { Wordmark } from "@/components/shell";
import { Illo } from "@/components/illustrations";

export const dynamic = "force-dynamic";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth">
      <section className="auth-side">
        <div className="brand">
          <Wordmark />
        </div>
        <div>
          <h1>Every client, in one place.</h1>
          <p>
            Who contacted us, what we sold, the work we&apos;re doing and what happens next. For Digiinn360 staff only; every sign-in is
            recorded.
          </p>
        </div>
        <div className="auth-art">
          <Illo name="welcome" size={300} decorative />
        </div>
      </section>
      <section className="auth-card">{children}</section>
    </div>
  );
}
