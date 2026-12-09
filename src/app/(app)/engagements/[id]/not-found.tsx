import Link from "next/link";
import { Illo } from "@/components/illustrations";

export default function EngagementNotFound() {
  return (
    <div>
      <nav className="crumbs" aria-label="Breadcrumb">
        <Link href="/engagements">Projects</Link>
      </nav>
      <div className="panel">
        <div className="empty-state">
          <Illo name="empty" size={120} />
          <b>We couldn&apos;t find that project</b>
          <p>The link may be wrong, or the project was removed. Open it again from the Projects list.</p>
          <Link className="btn primary" href="/engagements">
            Back to Projects
          </Link>
        </div>
      </div>
    </div>
  );
}
