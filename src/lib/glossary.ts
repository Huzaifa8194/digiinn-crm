/**
 * Plain-language words for everything in the CRM. Used by <Term>, the guide and the help cards.
 * Rule: a person who has never used a CRM should understand each line without asking.
 */
export const GLOSSARY = {
  crm: { word: "CRM", plain: "Customer Relationship Manager: one shared notebook of every company we talk to, what we promised them, and what happens next." },
  lead: { word: "Enquiry (lead)", plain: "Someone who filled in a form on our website or asked about our services. Nobody has replied to them yet, or we're just starting to." },
  deal: { word: "Deal", plain: "A piece of work we're trying to sell to a company, with a price. It moves step by step until they say yes (won) or no (lost)." },
  stage: { word: "Step (stage)", plain: "Where a deal or project is right now, e.g. 'Proposal sent'. Moving it to the next step tells everyone what happened." },
  call: { word: "Confidence", plain: "How sure the salesperson is the deal will be signed: Sure (commit), Likely (best case) or Early (pipeline)." },
  nextStep: { word: "Next step", plain: "The one thing someone has to do next, and by when. Every deal and client should always have one." },
  touch: { word: "Contact", plain: "Any time we spoke to the client: an email, a call, a meeting, or a reply that never came." },
  handover: { word: "Handover", plain: "When sales wins a deal, they fill in a short form so the delivery team knows exactly what was sold. Delivery then accepts it and the project begins." },
  engagement: { word: "Project (engagement)", plain: "The actual work we do for a client after they sign, e.g. a security test or an audit." },
  goNoGo: { word: "Ready-to-test check", plain: "Four things that must be in place before we start testing a client's systems, so testing is always legal and safe." },
  finding: { word: "Finding", plain: "A security problem we discovered while testing. The CRM only keeps a one-line summary; the full details stay in the report." },
  retest: { word: "Retest", plain: "A second check, after the client fixes the problems, to confirm they're really fixed." },
  renewal: { word: "Renewal", plain: "When a client's contract or licence is about to end, so we can offer to continue." },
  account: { word: "Client (account)", plain: "A company we work with or want to work with. All its deals, projects and people live on its page." },
  contact: { word: "Person at the client", plain: "Someone who works at the client company, e.g. their IT manager." },
  health: { word: "How the client feels", plain: "Happy, Needs attention or Unhappy. The account manager sets it after talking to the client, so everyone knows who needs extra care." },
  owner: { word: "Owner", plain: "The person at Digiinn360 responsible for this record. If something's stuck, they're who to ask." },
  pipeline: { word: "Deals list (pipeline)", plain: "All the deals we're working on right now, from first chat to signed." },
  target: { word: "Sales goal", plain: "How much new work (in rupees) we aim to sign this quarter (three months)." },
  stepUp: { word: "Confirm it's you", plain: "For risky actions the CRM asks for a fresh code from your authenticator app, so nobody can do them from your unlocked laptop." },
  audit: { word: "Activity record", plain: "A permanent, tamper-proof list of who did what and when. Nobody can edit or delete it." },
} as const;

export type GlossaryKey = keyof typeof GLOSSARY;
