/** Shown the instant a page is opened, while its data loads: the frame of a page, not a blank screen. */
export default function PageLoading() {
  return (
    <div className="pg-loading" aria-busy="true" aria-live="polite">
      <span className="sr-only">Loading the page…</span>
      <div className="pg-sk-head">
        <i className="sk sk-title" />
        <i className="sk sk-btn" />
      </div>
      <i className="sk sk-tabs" />
      <div className="pg-sk-body">
        <div className="pg-sk-main">
          {Array.from({ length: 6 }, (_, i) => (
            <i key={i} className="sk sk-row" style={{ animationDelay: `${i * 60}ms` }} />
          ))}
        </div>
        <div className="pg-sk-side">
          <i className="sk sk-card" />
          <i className="sk sk-card short" />
        </div>
      </div>
    </div>
  );
}
