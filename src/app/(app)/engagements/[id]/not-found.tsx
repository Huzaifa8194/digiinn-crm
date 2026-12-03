import Link from "next/link";

export default function EngagementNotFound() {
  return (
    <div>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/engagements">Engagements</Link>
      </nav>
      <div className="table-wrap">
        <div className="empty">
          <b>No engagement here</b>
          <p style={{ marginBottom: 12 }}>The link is wrong or the engagement was removed.</p>
          <Link className="btn dark" href="/engagements">
            Back to engagements
          </Link>
        </div>
      </div>
    </div>
  );
}
