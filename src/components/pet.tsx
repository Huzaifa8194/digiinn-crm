import { PET_COLORS, PETS, type Pet as PetKind, type PetColor } from "@/lib/notes-style";

export type Mood = "idle" | "alert" | "sleep" | "happy";

/** Mix a #rrggbb colour toward black (t < 0) or white (t > 0). */
function shade(hex: string, t: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => Math.round(t < 0 ? c * (1 + t) : c + (255 - c) * t));
  return `#${ch.map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}
const light = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 > 170;
};

const INK = "#231c17";

function Eyes({ x1, x2, y, mood, small }: { x1: number; x2: number; y: number; mood: Mood; small?: boolean }) {
  const r = small ? 0.85 : 1;
  if (mood === "sleep")
    return (
      <g stroke={INK} strokeWidth={2} strokeLinecap="round" fill="none">
        <path d={`M${x1 - 3.5} ${y} q3.5 3 7 0`} />
        <path d={`M${x2 - 3.5} ${y} q3.5 3 7 0`} />
      </g>
    );
  if (mood === "happy")
    return (
      <g stroke={INK} strokeWidth={2.2} strokeLinecap="round" fill="none">
        <path d={`M${x1 - 3.5} ${y + 1} q3.5 -4.5 7 0`} />
        <path d={`M${x2 - 3.5} ${y + 1} q3.5 -4.5 7 0`} />
      </g>
    );
  const big = mood === "alert" ? 1.25 : 1;
  return (
    <g className="pet-eyes">
      {[x1, x2].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy={y} rx={3.3 * r * big} ry={4.1 * r * big} fill={INK} />
          <circle cx={x + 1.1} cy={y - 1.5} r={1.25 * r * big} fill="#fff" />
        </g>
      ))}
    </g>
  );
}

function Cheeks({ x1, x2, y }: { x1: number; x2: number; y: number }) {
  return (
    <g fill="#ff8fa3" opacity={0.45}>
      <ellipse cx={x1} cy={y} rx={3.2} ry={2} />
      <ellipse cx={x2} cy={y} rx={3.2} ry={2} />
    </g>
  );
}

function Mouth({ x, y, mood }: { x: number; y: number; mood: Mood }) {
  if (mood === "alert") return <ellipse cx={x} cy={y + 1} rx={1.8} ry={2.2} fill={INK} />;
  if (mood === "sleep") return <path d={`M${x - 1.5} ${y + 0.5} h3`} stroke={INK} strokeWidth={1.6} strokeLinecap="round" />;
  return <path d={`M${x - 3} ${y} q1.5 2.2 3 0 q1.5 2.2 3 0`} stroke={INK} strokeWidth={1.6} fill="none" strokeLinecap="round" />;
}

/**
 * The little creature that looks after your notes. Drawn in SVG so it can blink, wag, hop when a
 * reminder is due, snooze at night and throw hearts when you tick something off.
 */
export function Pet({ kind, color, mood = "idle", size = 56 }: { kind: Exclude<PetKind, "none">; color?: PetColor | ""; mood?: Mood; size?: number }) {
  const fur = PET_COLORS[(color || PETS[kind].color) as PetColor] ?? "#f2a65a";
  const dark = shade(fur, -0.28);
  const pale = shade(fur, 0.55);
  return (
    <svg className={`pet pet-${kind} m-${mood}`} width={size} height={size} viewBox="0 0 64 64" aria-hidden>
      <ellipse cx="32" cy="61" rx="17" ry="2.5" fill="#000" opacity={0.14} className="pet-shadow" />
      <g className="pet-body">
        {kind === "cat" && (
          <>
            <path className="pet-tail" d="M46 55 C60 54 61 40 54 35" stroke={fur} strokeWidth={6} fill="none" strokeLinecap="round" />
            <ellipse cx="32" cy="48" rx="16" ry="12.5" fill={fur} />
            <ellipse cx="32" cy="51" rx="9" ry="7.5" fill={pale} />
            <polygon points="16,25 18,8 30,18" fill={fur} />
            <polygon points="48,25 46,8 34,18" fill={fur} />
            <polygon points="19,20 20,12.5 26,17.5" fill="#ff9fb2" />
            <polygon points="45,20 44,12.5 38,17.5" fill="#ff9fb2" />
            <ellipse cx="32" cy="31" rx="17.5" ry="15" fill={fur} />
            <g stroke={dark} strokeWidth={2} strokeLinecap="round">
              <path d="M32 17 v5" />
              <path d="M27 18 l1 4" />
              <path d="M37 18 l-1 4" />
            </g>
            <ellipse cx="26" cy="58.5" rx="5" ry="3" fill={pale} />
            <ellipse cx="38" cy="58.5" rx="5" ry="3" fill={pale} />
            <Eyes x1={25.5} x2={38.5} y={31} mood={mood} />
            <Cheeks x1={20} x2={44} y={37} />
            <path d="M30.5 35 h3 l-1.5 2z" fill="#ff7f98" />
            <Mouth x={32} y={37.5} mood={mood} />
            <g stroke={dark} strokeWidth={0.9} strokeLinecap="round" opacity={0.7}>
              <path d="M17 35 l-6 -1" />
              <path d="M17 37.5 l-6 1" />
              <path d="M47 35 l6 -1" />
              <path d="M47 37.5 l6 1" />
            </g>
          </>
        )}
        {kind === "bird" && (
          <>
            <path d="M30 15 q1 -8 7 -6 q-4 2 -3 6" fill={dark} />
            <circle cx="32" cy="35" r="20" fill={fur} />
            <ellipse cx="32" cy="42" rx="13" ry="11.5" fill={pale} />
            <ellipse className="pet-wing" cx="49" cy="38" rx="6.5" ry="10" fill={dark} transform="rotate(-18 49 38)" />
            <ellipse cx="15" cy="38" rx="5" ry="8.5" fill={dark} transform="rotate(18 15 38)" />
            <Eyes x1={25} x2={39} y={29} mood={mood} small />
            <Cheeks x1={21} x2={43} y={35} />
            <polygon points="28.5,33 35.5,33 32,38.5" fill="#f6a623" />
            <g stroke="#f6a623" strokeWidth={2} strokeLinecap="round">
              <path d="M27 55 v5 M25 60 h4" />
              <path d="M37 55 v5 M35 60 h4" />
            </g>
          </>
        )}
        {kind === "ball" && (
          <>
            <circle cx="32" cy="35" r="21" fill={fur} />
            <circle cx="24" cy="25" r="7" fill="#fff" opacity={0.22} />
            {(() => {
              const seam = light(fur) ? "#b3262f" : "#f6e7c8";
              return (
                <g fill="none" stroke={seam} strokeLinecap="round">
                  <path d="M12.5 27 C24 21 40 21 51.5 27" strokeWidth={1.4} />
                  <path d="M12 31.5 C24 25.5 40 25.5 52 31.5" strokeWidth={1.4} />
                  <path d="M13 29.2 C24 23 40 23 51 29.2" strokeWidth={1.6} strokeDasharray="1.6 2.2" />
                </g>
              );
            })()}
            <Eyes x1={25} x2={39} y={40} mood={mood} />
            <Cheeks x1={19.5} x2={44.5} y={46} />
            <Mouth x={32} y={46.5} mood={mood} />
            <ellipse cx="22" cy="58" rx="5" ry="2.6" fill="#fff" stroke="#d8d2c4" />
            <ellipse cx="42" cy="58" rx="5" ry="2.6" fill="#fff" stroke="#d8d2c4" />
          </>
        )}
        {kind === "blob" && (
          <>
            <path d="M32 12 q-1 -7 -8 -7 q2 5 8 7" fill="#5fbf7a" />
            <path className="pet-jelly" d="M32 12 C47 12 55 26 55 40 C55 52 45 58 32 58 C19 58 9 52 9 40 C9 26 17 12 32 12Z" fill={fur} />
            <ellipse cx="21" cy="24" rx="3.5" ry="6" fill="#fff" opacity={0.45} transform="rotate(-25 21 24)" />
            <Eyes x1={25} x2={39} y={36} mood={mood} />
            <Cheeks x1={19} x2={45} y={42} />
            <Mouth x={32} y={42.5} mood={mood} />
          </>
        )}
      </g>
      {mood === "sleep" && (
        <g className="pet-zz" fill={INK} fontFamily="var(--f-label)" fontWeight={700}>
          <text x="48" y="14" fontSize="9">
            z
          </text>
          <text x="54" y="7" fontSize="7">
            z
          </text>
        </g>
      )}
      {mood === "happy" && (
        <g className="pet-hearts" fill="#ff4f7b">
          <path d="M14 12 c-2 -3 -6 -1 -4 2 l4 4 l4 -4 c2 -3 -2 -5 -4 -2z" />
          <path d="M50 8 c-1.5 -2.2 -4.5 -0.8 -3 1.5 l3 3 l3 -3 c1.5 -2.3 -1.5 -3.7 -3 -1.5z" />
        </g>
      )}
    </svg>
  );
}
