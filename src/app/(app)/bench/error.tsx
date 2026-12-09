"use client";

import { WarningCircle } from "@phosphor-icons/react";

export default function BenchError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="panel" role="alert">
      <div className="empty-state">
        <WarningCircle size={40} weight="duotone" color="var(--red)" aria-hidden />
        <b>The Team schedule didn&apos;t load</b>
        <p>The database didn&apos;t answer. Nothing you typed was lost. Wait a moment, then try again.</p>
        <button className="btn primary" onClick={() => retry()}>
          Try again
        </button>
      </div>
    </div>
  );
}
