export default function BenchLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <div className="page-head">
        <h1>The Bench</h1>
        <span className="sub">Loading…</span>
      </div>
      <div className="table-wrap">
        <div className="empty">Loading the next eight weeks…</div>
      </div>
    </div>
  );
}
