"use client";

import { AlertCircle } from "lucide-react";

export default function EngagementsError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="table-wrap" role="alert">
      <div className="empty">
        <AlertCircle aria-hidden size={22} strokeWidth={1.75} style={{ color: "var(--red)", marginBottom: 6 }} />
        <b>Engagements didn&apos;t load</b>
        <p style={{ marginBottom: 12 }}>The database didn&apos;t answer. Nothing you entered was lost; try again in a moment.</p>
        <button className="btn dark" onClick={() => retry()}>
          Try again
        </button>
      </div>
    </div>
  );
}
