export default function BenchLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <div className="page-head">
        <h1>Team schedule</h1>
        <span className="sub">Loading…</span>
      </div>
      <div className="panel">
        <div className="empty-state">Loading the next eight weeks…</div>
      </div>
    </div>
  );
}
