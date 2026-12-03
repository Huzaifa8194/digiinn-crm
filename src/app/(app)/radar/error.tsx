"use client";

import { useEffect } from "react";

export default function RadarError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = (error as { digest?: string } | null)?.digest;
  return (
    <div className="panel empty" role="alert">
      <b>The renewal radar didn&apos;t load</b>
      <p>Something went wrong reading renewals. Try again; if it keeps failing, tell an admin{digest ? ` and quote ${digest}` : ""}.</p>
      <p style={{ marginTop: 12 }}>
        <button type="button" className="btn dark" onClick={() => retry()}>
          Try again
        </button>
      </p>
    </div>
  );
}
