/**
 * Hand-drawn spot illustrations for the CRM, in The Scorecard palette.
 * Server-safe (pure SVG). Each one stands for one idea a newcomer needs to grasp.
 * Usage: <Illo name="inbox" size={140} />
 */

const C = {
  green: "#01411C",
  green2: "#0A5A2C",
  leaf: "#1F8A4C",
  mint: "#DCEFE2",
  gold: "#FFC629",
  goldDeep: "#E0A800",
  black: "#0C1210",
  paper: "#FFFFFF",
  ground: "#F3F5EF",
  rule: "#D3D9CE",
  red: "#E5203A",
  orange: "#F0562B",
  blue: "#2F6FDB",
  teal: "#0E9F95",
  violet: "#7C4DDB",
  skin1: "#C98B5E",
  skin2: "#8D5A3B",
  skin3: "#E7B48A",
};

export type IlloName =
  | "welcome"
  | "inbox"
  | "handshake"
  | "handover"
  | "shield"
  | "report"
  | "renew"
  | "team"
  | "journey"
  | "trophy"
  | "lock"
  | "radar"
  | "empty"
  | "allclear"
  | "people"
  | "wire";

const ALT: Record<IlloName, string> = {
  welcome: "A person waving beside a scoreboard",
  inbox: "A letter dropping into an inbox tray",
  handshake: "Two hands shaking on a deal",
  handover: "A checklist being passed from one hand to another",
  shield: "A shield with a magnifying glass, for security testing",
  report: "A report with a chart and an approval stamp",
  renew: "A calendar with a circular arrow, for renewals",
  team: "Three team members in front of a weekly calendar",
  journey: "A path with milestones from first contact to renewal",
  trophy: "A trophy with confetti",
  lock: "A padlock and key",
  radar: "A round field with dots marking what needs attention",
  empty: "A magnifying glass over an empty box",
  allclear: "A big tick inside a sun, meaning nothing to do",
  people: "A group of people with ID badges",
  wire: "Coloured threads flowing across a dark field",
};

export function Illo({ name, size = 140, className, decorative = false }: { name: IlloName; size?: number; className?: string; decorative?: boolean }) {
  const Art = ART[name];
  return (
    <svg
      viewBox="0 0 160 120"
      width={size}
      height={(size * 120) / 160}
      className={className}
      role={decorative ? undefined : "img"}
      aria-hidden={decorative || undefined}
      aria-label={decorative ? undefined : ALT[name]}
      style={{ flex: "none", display: "block" }}
    >
      <Art />
    </svg>
  );
}

/* ---------- shared bits ---------- */

const Blob = ({ fill = C.mint }: { fill?: string }) => (
  <path d="M24 70c-6-26 14-50 44-54 26-4 52 4 66 22 14 20 8 48-14 60-24 14-66 14-84 2C28 94 26 82 24 70z" fill={fill} />
);
const Spark = ({ x, y, s = 1, fill = C.gold }: { x: number; y: number; s?: number; fill?: string }) => (
  <path transform={`translate(${x} ${y}) scale(${s})`} d="M0-7 2-2 7 0 2 2 0 7-2 2-7 0-2-2z" fill={fill} />
);
const Person = ({ x, y, skin, shirt, s = 1 }: { x: number; y: number; skin: string; shirt: string; s?: number }) => (
  <g transform={`translate(${x} ${y}) scale(${s})`}>
    <path d="M-15 34c0-13 7-21 15-21s15 8 15 21z" fill={shirt} />
    <circle cx="0" cy="2" r="9" fill={skin} />
    <path d="M-9 0c0-7 4-11 9-11s9 4 9 10c-3-3-8-4-12-3-2 1-4 2-6 4z" fill={C.black} />
  </g>
);

/* ---------- art ---------- */

const ART: Record<IlloName, () => React.ReactElement> = {
  welcome: () => (
    <>
      <Blob />
      <rect x="70" y="22" width="68" height="44" rx="4" fill={C.black} />
      <rect x="76" y="28" width="26" height="14" rx="2" fill={C.green2} />
      <rect x="106" y="28" width="26" height="14" rx="2" fill={C.green2} />
      <text x="89" y="39" fontSize="10" fontWeight="700" fill={C.gold} textAnchor="middle" fontFamily="sans-serif">48</text>
      <text x="119" y="39" fontSize="10" fontWeight="700" fill={C.paper} textAnchor="middle" fontFamily="sans-serif">35</text>
      <rect x="76" y="48" width="56" height="5" rx="2.5" fill={C.green2} />
      <rect x="76" y="48" width="38" height="5" rx="2.5" fill={C.gold} />
      <rect x="86" y="66" width="4" height="26" fill={C.black} />
      <rect x="118" y="66" width="4" height="26" fill={C.black} />
      <Person x={44} y={58} skin={C.skin1} shirt={C.green} />
      <path d="M57 74l10-14" stroke={C.skin1} strokeWidth="6" strokeLinecap="round" />
      <circle cx="68" cy="58" r="4.5" fill={C.skin1} />
      <Spark x={58} y={40} s={0.8} />
      <Spark x={146} y={18} s={0.7} fill={C.orange} />
      <rect x="20" y="94" width="124" height="4" rx="2" fill={C.leaf} opacity=".35" />
    </>
  ),
  inbox: () => (
    <>
      <Blob />
      <path d="M36 70h88l-8 28H44z" fill={C.green} />
      <path d="M36 70h24l6 10h28l6-10h24" fill="none" stroke={C.paper} strokeWidth="3" strokeLinejoin="round" />
      <g transform="rotate(-12 86 40)">
        <rect x="62" y="22" width="48" height="34" rx="3" fill={C.paper} stroke={C.black} strokeWidth="2" />
        <path d="M62 24l24 18 24-18" fill="none" stroke={C.black} strokeWidth="2" strokeLinejoin="round" />
        <circle cx="104" cy="28" r="7" fill={C.red} />
        <text x="104" y="31.5" fontSize="9" fontWeight="700" fill={C.paper} textAnchor="middle" fontFamily="sans-serif">1</text>
      </g>
      <path d="M48 46c4-6 8-9 14-10M44 58c3-4 6-6 10-7" stroke={C.goldDeep} strokeWidth="3" strokeLinecap="round" fill="none" />
      <Spark x={132} y={30} />
    </>
  ),
  handshake: () => (
    <>
      <Blob />
      <rect x="14" y="58" width="34" height="18" rx="3" fill={C.green} />
      <rect x="112" y="58" width="34" height="18" rx="3" fill={C.black} />
      <path d="M46 60c10-6 20-6 30-2l12 6" stroke={C.skin2} strokeWidth="16" strokeLinecap="round" fill="none" />
      <path d="M114 60c-10-6-22-6-32 0l-10 8" stroke={C.skin3} strokeWidth="16" strokeLinecap="round" fill="none" />
      <path d="M70 70c4 3 10 4 16 2" stroke={C.black} strokeOpacity=".25" strokeWidth="2" fill="none" strokeLinecap="round" />
      <Spark x={80} y={30} s={1.2} />
      <Spark x={60} y={38} s={0.6} fill={C.orange} />
      <Spark x={102} y={36} s={0.7} fill={C.blue} />
    </>
  ),
  handover: () => (
    <>
      <Blob />
      <path d="M18 82c12-2 22-8 30-16" stroke={C.skin1} strokeWidth="12" strokeLinecap="round" fill="none" />
      <path d="M142 82c-12-2-22-8-30-16" stroke={C.skin2} strokeWidth="12" strokeLinecap="round" fill="none" />
      <rect x="54" y="20" width="52" height="66" rx="4" fill={C.paper} stroke={C.black} strokeWidth="2" />
      <rect x="68" y="15" width="24" height="10" rx="3" fill={C.gold} stroke={C.black} strokeWidth="2" />
      {[36, 50, 64].map((y, i) => (
        <g key={y}>
          <rect x="62" y={y - 5} width="10" height="10" rx="2" fill={i < 2 ? C.leaf : C.paper} stroke={C.black} strokeWidth="1.5" />
          {i < 2 && <path d={`M64 ${y}l2.5 2.5L71 ${y - 3}`} stroke={C.paper} strokeWidth="2" fill="none" strokeLinecap="round" />}
          <rect x="76" y={y - 2} width="22" height="4" rx="2" fill={C.rule} />
        </g>
      ))}
      <path d="M100 98l10 0" stroke={C.green} strokeWidth="3" strokeLinecap="round" />
      <path d="M106 94l5 4-5 4" stroke={C.green} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  shield: () => (
    <>
      <Blob />
      <path d="M70 18l34 12v26c0 24-16 38-34 46-18-8-34-22-34-46V30z" fill={C.green} />
      <path d="M70 28l24 8v20c0 17-11 27-24 33z" fill={C.green2} />
      <path d="M58 58l9 9 17-19" stroke={C.gold} strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="116" cy="70" r="16" fill={C.paper} stroke={C.black} strokeWidth="4" />
      <circle cx="116" cy="70" r="9" fill={C.mint} />
      <path d="M128 82l12 12" stroke={C.black} strokeWidth="6" strokeLinecap="round" />
      <Spark x={34} y={30} s={0.7} fill={C.orange} />
    </>
  ),
  report: () => (
    <>
      <Blob />
      <rect x="40" y="16" width="70" height="88" rx="4" fill={C.paper} stroke={C.black} strokeWidth="2" />
      <rect x="50" y="26" width="34" height="6" rx="3" fill={C.black} />
      <rect x="50" y="38" width="50" height="4" rx="2" fill={C.rule} />
      <rect x="50" y="46" width="44" height="4" rx="2" fill={C.rule} />
      <rect x="52" y="74" width="9" height="18" fill={C.red} />
      <rect x="65" y="66" width="9" height="26" fill={C.orange} />
      <rect x="78" y="80" width="9" height="12" fill={C.gold} />
      <rect x="91" y="84" width="9" height="8" fill={C.leaf} />
      <g transform="rotate(-14 120 44)">
        <circle cx="120" cy="44" r="18" fill="none" stroke={C.red} strokeWidth="3" />
        <text x="120" y="47.5" fontSize="9" fontWeight="800" fill={C.red} textAnchor="middle" fontFamily="sans-serif">SENT</text>
      </g>
    </>
  ),
  renew: () => (
    <>
      <Blob />
      <rect x="42" y="26" width="76" height="70" rx="6" fill={C.paper} stroke={C.black} strokeWidth="2" />
      <rect x="42" y="26" width="76" height="18" rx="6" fill={C.green} />
      <rect x="54" y="20" width="5" height="12" rx="2" fill={C.black} />
      <rect x="101" y="20" width="5" height="12" rx="2" fill={C.black} />
      {[0, 1, 2, 3].map((c) =>
        [0, 1, 2].map((r) => <rect key={`${c}${r}`} x={52 + c * 15} y={52 + r * 13} width="10" height="8" rx="1.5" fill={c === 2 && r === 1 ? C.gold : C.rule} />),
      )}
      <path d="M128 52a24 24 0 1 1-8-18" stroke={C.orange} strokeWidth="5" fill="none" strokeLinecap="round" />
      <path d="M114 28l8 6-8 6" stroke={C.orange} strokeWidth="5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  team: () => (
    <>
      <Blob />
      <rect x="30" y="16" width="100" height="40" rx="4" fill={C.paper} stroke={C.black} strokeWidth="2" />
      {[0, 1, 2, 3, 4].map((i) => (
        <g key={i}>
          <rect x={38 + i * 18} y="24" width="14" height="6" rx="2" fill={C.rule} />
          <rect x={38 + i * 18} y="34" width="14" height="14" rx="2" fill={i === 2 ? C.red : i === 4 ? C.mint : C.leaf} opacity={i === 4 ? 1 : 0.85} />
        </g>
      ))}
      <Person x={52} y={66} skin={C.skin3} shirt={C.blue} s={0.9} />
      <Person x={80} y={62} skin={C.skin2} shirt={C.green} />
      <Person x={108} y={66} skin={C.skin1} shirt={C.violet} s={0.9} />
    </>
  ),
  journey: () => (
    <>
      <Blob />
      <path d="M18 96c26 0 22-30 48-30s26 24 46-6 24-30 32-34" stroke={C.black} strokeWidth="4" fill="none" strokeLinecap="round" strokeDasharray="1 8" />
      {[
        [18, 96, C.gold],
        [52, 70, C.orange],
        [84, 74, C.blue],
        [112, 58, C.teal],
        [144, 26, C.leaf],
      ].map(([x, y, f], i) => (
        <g key={i}>
          <circle cx={x as number} cy={y as number} r="9" fill={f as string} stroke={C.black} strokeWidth="2" />
          <text x={x as number} y={(y as number) + 3.5} fontSize="9" fontWeight="800" fill={C.black} textAnchor="middle" fontFamily="sans-serif">{i + 1}</text>
        </g>
      ))}
      <path d="M144 26V8l14 5-14 5" fill={C.red} stroke={C.black} strokeWidth="1.5" strokeLinejoin="round" />
    </>
  ),
  trophy: () => (
    <>
      <Blob />
      <path d="M56 24h48v20c0 16-11 26-24 26S56 60 56 44z" fill={C.gold} stroke={C.black} strokeWidth="2" />
      <path d="M56 30H42c0 14 8 20 16 20M104 30h14c0 14-8 20-16 20" stroke={C.black} strokeWidth="3" fill="none" />
      <rect x="74" y="70" width="12" height="14" fill={C.goldDeep} stroke={C.black} strokeWidth="2" />
      <rect x="60" y="84" width="40" height="12" rx="2" fill={C.green} stroke={C.black} strokeWidth="2" />
      {[
        [30, 30, C.red, 20],
        [130, 26, C.blue, -20],
        [28, 70, C.teal, 40],
        [134, 70, C.orange, -30],
        [44, 14, C.violet, 10],
        [118, 10, C.leaf, 60],
      ].map(([x, y, f, r], i) => (
        <rect key={i} x={x as number} y={y as number} width="8" height="4" rx="1" fill={f as string} transform={`rotate(${r} ${x} ${y})`} />
      ))}
      <Spark x={80} y={44} s={0.9} fill={C.paper} />
    </>
  ),
  lock: () => (
    <>
      <Blob />
      <path d="M58 52V40a22 22 0 0 1 44 0v12" stroke={C.black} strokeWidth="8" fill="none" />
      <rect x="46" y="50" width="68" height="52" rx="8" fill={C.green} />
      <circle cx="80" cy="72" r="8" fill={C.gold} />
      <rect x="77" y="76" width="6" height="14" rx="3" fill={C.gold} />
      <g transform="rotate(-30 128 84)">
        <circle cx="128" cy="84" r="9" fill="none" stroke={C.goldDeep} strokeWidth="5" />
        <path d="M137 84h18M149 84v6M155 84v5" stroke={C.goldDeep} strokeWidth="5" strokeLinecap="round" />
      </g>
    </>
  ),
  radar: () => (
    <>
      <Blob />
      <circle cx="80" cy="62" r="46" fill={C.green} />
      <circle cx="80" cy="62" r="32" fill="none" stroke={C.green2} strokeWidth="8" />
      <circle cx="80" cy="62" r="46" fill="none" stroke={C.paper} strokeOpacity=".7" strokeWidth="2" />
      <rect x="77" y="52" width="6" height="20" fill="#D9C99A" />
      {[
        [110, 34, C.gold],
        [46, 46, C.orange],
        [108, 86, C.blue],
        [58, 92, C.red],
      ].map(([x, y, f], i) => (
        <g key={i}>
          <line x1="80" y1="62" x2={x as number} y2={y as number} stroke={f as string} strokeWidth="2.5" />
          <circle cx={x as number} cy={y as number} r="6" fill={f as string} stroke={C.paper} strokeWidth="1.5" />
        </g>
      ))}
    </>
  ),
  empty: () => (
    <>
      <Blob fill={C.ground} />
      <path d="M40 60l40-16 40 16-40 16z" fill={C.rule} />
      <path d="M40 60v28l40 16V76zM120 60v28l-40 16V76z" fill={C.paper} stroke={C.black} strokeWidth="2" strokeLinejoin="round" />
      <circle cx="108" cy="34" r="14" fill={C.paper} stroke={C.black} strokeWidth="4" />
      <path d="M118 44l12 12" stroke={C.black} strokeWidth="6" strokeLinecap="round" />
      <text x="108" y="39" fontSize="14" fontWeight="800" fill={C.black} textAnchor="middle" fontFamily="sans-serif">?</text>
    </>
  ),
  allclear: () => (
    <>
      <Blob />
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        return <line key={i} x1={80 + Math.cos(a) * 36} y1={60 + Math.sin(a) * 36} x2={80 + Math.cos(a) * 46} y2={60 + Math.sin(a) * 46} stroke={C.gold} strokeWidth="5" strokeLinecap="round" />;
      })}
      <circle cx="80" cy="60" r="28" fill={C.gold} />
      <path d="M68 60l8 9 17-19" stroke={C.black} strokeWidth="6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </>
  ),
  people: () => (
    <>
      <Blob />
      <Person x={46} y={58} skin={C.skin2} shirt={C.teal} s={0.95} />
      <Person x={80} y={52} skin={C.skin3} shirt={C.black} s={1.1} />
      <Person x={114} y={58} skin={C.skin1} shirt={C.orange} s={0.95} />
      <rect x="72" y="80" width="16" height="12" rx="2" fill={C.gold} stroke={C.black} strokeWidth="1.5" />
      <rect x="40" y="82" width="12" height="9" rx="2" fill={C.paper} stroke={C.black} strokeWidth="1.5" />
      <rect x="108" y="82" width="12" height="9" rx="2" fill={C.paper} stroke={C.black} strokeWidth="1.5" />
    </>
  ),
  wire: () => (
    <>
      <rect x="10" y="12" width="140" height="96" rx="10" fill={C.black} />
      {[C.orange, C.blue, C.teal, C.gold, C.violet].map((f, i) => (
        <path key={i} d={`M18 ${30 + i * 16}C50 ${30 + i * 16} 60 ${24 + i * 14} 84 ${26 + i * 15}S120 ${34 + i * 12} ${100 + i * 10} ${32 + i * 13}`} stroke={f} strokeWidth="5" fill="none" strokeLinecap="round" opacity={i === 3 ? 0.45 : 1} />
      ))}
      <rect x="84" y="16" width="3" height="88" fill={C.gold} />
    </>
  ),
};
