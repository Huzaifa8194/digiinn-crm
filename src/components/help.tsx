import { Lightbulb } from "@phosphor-icons/react/ssr";
import { GuideFrame } from "./help-client";

export { Term, Visibility } from "./help-client";

/**
 * "What is this page?" — a friendly card at the top of every screen: an illustration,
 * one sentence on what the page is for, and what you can do here. Hide it once you know;
 * a small "How this page works" button brings it back.
 *
 * The points are rendered here (server side, keyed), so pages can pass a plain array.
 */
export function PageGuide({
  id,
  title,
  art,
  lead,
  points,
  compact,
}: {
  id: string;
  title: string;
  art: React.ReactNode;
  lead: React.ReactNode;
  points?: React.ReactNode[];
  /** One slim row: small picture, title and lead, points inline. For busy working screens. */
  compact?: boolean;
}) {
  return (
    <GuideFrame id={id} title={title} art={art} compact={compact}>
      <h2>{title}</h2>
      <p>{lead}</p>
      {points && points.length > 0 && (
        <ul>
          {points.map((p, i) => (
            <li key={i}>
              <Lightbulb size={16} weight="duotone" aria-hidden />
              <span>{p}</span>
            </li>
          ))}
        </ul>
      )}
    </GuideFrame>
  );
}
