export default function EngagementsLoading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <div className="page-head">
        <h1>Projects</h1>
        <span className="sub">Loading…</span>
      </div>
      <div className="panel">
        <div className="empty-state">Loading projects…</div>
      </div>
    </div>
  );
}
