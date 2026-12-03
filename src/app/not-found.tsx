import Link from "next/link";

export default function NotFound() {
  return (
    <main
      style={{
        minHeight: "100dvh",
        display: "grid",
        placeItems: "center",
        background: "var(--black)",
        color: "#fff",
        padding: 24,
        textAlign: "center",
      }}
    >
      <div>
        <p className="num" style={{ fontSize: 120, lineHeight: 1, color: "var(--gold)" }}>
          404
        </p>
        <h1 style={{ font: "700 28px var(--f-label)", marginTop: 8 }}>Out of the ground</h1>
        <p style={{ color: "var(--black-mute)", marginTop: 6, maxWidth: "40ch" }}>
          That page doesn&apos;t exist, or you don&apos;t have access to it.
        </p>
        <Link className="btn primary" href="/pipeline" style={{ marginTop: 20 }}>
          Back to the pipeline
        </Link>
      </div>
    </main>
  );
}
