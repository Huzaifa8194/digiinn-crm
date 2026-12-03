export default function EngagementsLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <div className="page-head">
        <h1>Engagements</h1>
        <span className="sub">Loading…</span>
      </div>
      <div className="table-wrap">
        <div className="empty">Loading engagements…</div>
      </div>
    </div>
  );
}
