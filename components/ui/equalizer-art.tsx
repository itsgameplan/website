import type { ReactNode } from "react";

/**
 * The cartoons of "The Great Equalizer" on /software: flat 1950s television drawings in the blues of the old computer's screen.
 * Two characters, the robot (its head is that computer) and people in suits, are posed for each scene. Every scene is 640 x 480.
 * What moves is in gameplan.css (.gq-*).
 */
const INK = "#062038", WHITE = "#f4fbff", PAPER = "#c3e8ff", LIGHT = "#8fcdf5", MID = "#4f9fdc", DEEP = "#1d5c99", NIGHT = "#0c2f55";
export type ArtWords = { bubble: [string, string]; tools: [string, string, string, string, string, string]; trend: string; done: string };

const line = { stroke: INK, strokeWidth: 4, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const word = { fontFamily: "Anton, Impact, sans-serif", fill: INK, textAnchor: "middle" } as const;

/** The dots of cheap colour printing, laid a little off the shape they shade. */
export function ArtDefs() {
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <defs>
        <pattern id="gq-dots" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><circle cx="4.5" cy="4.5" r="2.1" fill={DEEP} opacity=".34" /></pattern>
      </defs>
    </svg>
  );
}

/** A bendy limb with a white glove at its end. */
function Limb({ d, hand, width = 9, color = INK }: { d: string; hand?: [number, number]; width?: number; color?: string }) {
  return <><path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" />{hand && <circle cx={hand[0]} cy={hand[1]} r="10" fill={WHITE} {...line} strokeWidth={3.5} />}</>;
}
/** The pie-cut eyes of the period. `cut` is where the slice points, in degrees. */
function PieEye({ x, y, r = 8, cut = -30 }: { x: number; y: number; r?: number; cut?: number }) {
  return <g transform={`translate(${x} ${y}) rotate(${cut})`}><ellipse rx={r} ry={r * 1.25} fill={WHITE} /><path d={`M0 0 L${r * 1.3} ${-r * .55} L${r * 1.3} ${r * .55}Z`} fill={INK} /></g>;
}

/** Stands on (x, y), about 235 high. */
function Robot({ x, y, scale = 1, tilt = 0, look = 0, back, arms, legs = true }: { x: number; y: number; scale?: number; tilt?: number; look?: number; back?: ReactNode; arms?: ReactNode; legs?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${tilt}) scale(${scale})`}>
      {back}
      {legs && <><Limb d="M-19 -30 V-8" /><Limb d="M19 -30 V-8" />
        <path d="M-42 0 Q-42 -14 -24 -14 H-10 V0Z M10 0 V-14 H24 Q42 -14 42 0Z" fill={DEEP} {...line} /></>}
      <path d="M-34 -116 H34 L45 -38 Q45 -28 36 -28 H-36 Q-45 -28 -45 -38Z" fill={LIGHT} {...line} />
      <path d="M10 -113 H31 L42 -38 Q42 -31 35 -31 H16Z" fill="url(#gq-dots)" />
      <rect x="-22" y="-98" width="44" height="34" rx="5" fill={WHITE} {...line} strokeWidth={3} />
      <text {...word} x="0" y="-72" fontSize="26">AI</text>
      <g fill={INK}><circle cx="-14" cy="-47" r="4" /><circle cx="0" cy="-47" r="4" /><circle cx="14" cy="-47" r="4" /></g>
      <rect x="-11" y="-127" width="22" height="13" fill={DEEP} {...line} />
      <g className="gq-head">
        <path d="M0 -204 V-222" {...line} /><circle className="gq-bulb" cx="0" cy="-228" r="7" fill={WHITE} {...line} />
        <rect x="-52" y="-204" width="104" height="78" rx="13" fill={WHITE} {...line} />
        <rect x="-42" y="-195" width="84" height="52" rx="13" fill={NIGHT} {...line} strokeWidth={3} />
        <g className="gq-eyes" transform={`translate(${look} 0)`}><PieEye x={-15} y={-173} cut={look < 0 ? 210 : -30} /><PieEye x={15} y={-173} cut={look < 0 ? 210 : -30} /></g>
        <path d={`M${-13 + look} -156 Q${look} -146 ${13 + look} -156`} fill="none" stroke={WHITE} strokeWidth="3.5" strokeLinecap="round" />
        <path d="M14 -134 H38 M-38 -134 h5" {...line} strokeWidth={3} />
      </g>
      {arms}
    </g>
  );
}

/** In a suit, on (x, y), about 215 high, facing right unless `flip`. */
function Person({ x, y, scale = 1, flip, woman, hat = true, legs, arms, mouth = "M8 -165 Q16 -161 21 -167", tilt = 0, suit = DEEP }: {
  x: number; y: number; scale?: number; flip?: boolean; woman?: boolean; hat?: boolean; legs?: ReactNode; arms?: ReactNode; mouth?: string; tilt?: number; suit?: string;
}) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -scale : scale} ${scale}) rotate(${tilt})`}>
      {legs ?? (woman
        ? <><Limb d="M-10 -50 V-5" width={6} /><Limb d="M12 -50 V-5" width={6} /><path d="M-16 0 L-14 -8 L4 0Z M6 0 L8 -8 L26 0Z" fill={INK} {...line} strokeWidth={3} /></>
        : <><path d="M-24 -80 H24 L20 -6 H6 L1 -58 L-6 -6 H-20Z" fill={INK} {...line} /><path d="M-22 0 Q-20 -9 -8 -8 L2 0Z M4 0 Q6 -9 16 -8 L28 0Z" fill={INK} {...line} /></>)}
      {woman && <path d="M-22 -84 H22 L27 -42 H-27Z" fill={suit} {...line} />}
      <path d={woman ? "M-19 -144 Q0 -152 19 -144 L24 -78 H-24Z" : "M-27 -146 Q0 -156 27 -146 L35 -72 H-35Z"} fill={suit} {...line} />
      <path d={woman ? "M-19 -143 L-6 -148 L-9 -80 H-23Z" : "M-26 -145 L-9 -150 L-13 -74 H-33Z"} fill="url(#gq-dots)" />
      <path d="M-8 -150 H14 L5 -108Z" fill={WHITE} {...line} strokeWidth={3} />
      {!woman && <path d="M1 -148 H8 L11 -124 L5 -112 L0 -124Z" fill={MID} {...line} strokeWidth={2.5} />}
      <path d="M-22 -200 Q-26 -156 2 -152 Q26 -154 24 -200Z" fill={PAPER} {...line} />
      {woman && <path d="M-22 -160 Q-40 -170 -32 -200 Q-26 -226 4 -224 Q30 -222 28 -196 Q12 -194 4 -206 Q-6 -190 -16 -188 Q-12 -170 -22 -160Z" fill={INK} {...line} />}
      <path d="M22 -188 Q38 -182 24 -176" fill={PAPER} {...line} strokeWidth={3.5} />
      <circle cx="13" cy="-188" r="3.4" fill={INK} /><circle cx="0" cy="-188" r="3.4" fill={INK} />
      <path d={mouth} fill="none" {...line} strokeWidth={3} />
      {!woman && hat && <><path d="M-24 -206 L-18 -236 Q0 -228 18 -236 L24 -206Z" fill={suit} {...line} /><path d="M-23 -211 L-21 -219 H21 L23 -211Z" fill={WHITE} /><path d="M-40 -202 Q0 -214 40 -202 Q0 -192 -40 -202Z" fill={suit} {...line} /></>}
      {arms}
    </g>
  );
}

/** Drawn in a box of 40 around its middle. */
const ICONS = {
  doc: <><path d="M-12 -16 H6 L13 -9 V16 H-12Z" fill={WHITE} {...line} strokeWidth={2.5} /><text {...word} x="0" y="10" fontSize="19">W</text></>,
  mail: <><rect x="-17" y="-12" width="34" height="24" rx="2" fill={WHITE} {...line} strokeWidth={2.8} /><path d="M-16 -11 L0 3 L16 -11" fill="none" {...line} strokeWidth={2.8} /></>,
  camera: <><rect x="-15" y="-15" width="30" height="30" rx="9" fill="none" {...line} strokeWidth={3.4} /><circle r="7" fill="none" {...line} strokeWidth={3.4} /><circle cx="8.5" cy="-8.5" r="2" fill={INK} /></>,
  web: <><circle r="16" fill={WHITE} {...line} strokeWidth={2.8} /><path d="M-16 0 H16 M0 -16 Q-13 0 0 16 Q13 0 0 -16" fill="none" {...line} strokeWidth={2.6} /></>,
  chart: <><path d="M-15 -15 V15 H16" fill="none" {...line} strokeWidth={3} /><path d="M-8 9 V2 M0 9 V-5 M8 9 V-12" {...line} strokeWidth={5} /></>,
  calendar: <><rect x="-15" y="-12" width="30" height="27" rx="3" fill={WHITE} {...line} strokeWidth={2.8} /><path d="M-15 -4 H15 M-7 -16 V-9 M7 -16 V-9" {...line} strokeWidth={2.8} /><path d="M-7 6 L-2 11 L8 1" fill="none" {...line} strokeWidth={2.8} /></>,
};

function Departments({ w }: { w: ArtWords }) {
  const tools: [number, number, keyof typeof ICONS][] = [[58, 382, "doc"], [162, 356, "mail"], [270, 340, "camera"], [382, 340, "web"], [486, 356, "chart"], [584, 382, "calendar"]];
  return <>
    <rect width="640" height="480" fill={PAPER} />
    <path d="M0 330 Q320 236 640 330 V480 H0Z" fill={LIGHT} opacity=".55" /><path d="M0 404 Q320 310 640 404 V480 H0Z" fill={LIGHT} opacity=".7" />
    <circle cx="372" cy="126" r="112" fill={WHITE} opacity=".6" /><circle cx="380" cy="134" r="112" fill="url(#gq-dots)" />
    {tools.map(([x, y]) => <path key={x} className="gq-flow" d={`M372 258 C${372 + (x - 372) * .55} 268 ${x} ${y - 78} ${x} ${y - 26}`} fill="none" stroke={INK} strokeWidth="3" strokeDasharray="8 8" />)}
    <Person x={196} y={246} arms={<><Limb d="M-29 -138 Q-54 -112 -40 -88 Q-30 -80 -26 -92" hand={[-27, -88]} /><Limb d="M28 -138 Q52 -122 62 -146" hand={[64, -152]} /></>} />
    <Robot x={372} y={246} look={-6} arms={<><Limb d="M-38 -104 Q-72 -92 -78 -128" hand={[-79, -134]} /><Limb d="M38 -104 Q74 -84 56 -56" hand={[52, -50]} /></>} />
    <path d="M108 248 H468 L456 264 H120Z" fill={DEEP} {...line} />
    {tools.map(([x, y, icon], i) => (
      <g key={icon} transform={`translate(${x} ${y})`}>
        <g className="gq-bob" style={{ animationDelay: `${-i * .7}s` }}>
          <rect x="-22" y="-22" width="52" height="52" rx="9" fill={DEEP} opacity=".5" /><rect x="-26" y="-26" width="52" height="52" rx="9" fill={WHITE} {...line} strokeWidth={3} />{ICONS[icon]}
          <rect x="-49" y="36" width="98" height="30" rx="5" fill={INK} /><text {...word} x="0" y="58" fontSize="19" fill={WHITE} letterSpacing=".5">{w.tools[i]}</text>
        </g>
      </g>
    ))}
  </>;
}

/** The mountain: rows of books, each row shorter than the one it stands on. */
const BOOKS = Array.from({ length: 11 }, (_, row) => {
  const count = Math.max(1, 5 - Math.ceil(row / 2.4)), y = 412 - row * 32;
  return Array.from({ length: count }, (_, i) => {
    const seed = (row * 7 + i * 13) % 10, wide = 66 + seed * 2;
    return { x: 176 + (i - (count - 1) / 2) * 71 + (row % 2 ? 9 : -7), y, wide, turn: (seed - 4.5) * .8, fill: [DEEP, WHITE, MID, LIGHT, DEEP][(row * 2 + i) % 5] };
  });
}).flat();

function Memory({ w }: { w: ArtWords }) {
  return <>
    <rect width="640" height="480" fill={LIGHT} />
    <path d="M0 0 H640 V200 Q420 130 300 240 T0 250Z" fill={PAPER} opacity=".75" /><path d="M0 428 H640 V480 H0Z" fill={DEEP} />
    <path d="M10 432 Q70 250 160 62 Q260 210 352 432Z" fill="url(#gq-dots)" />
    {BOOKS.map((b, i) => (
      <g key={i} transform={`translate(${b.x} ${b.y}) rotate(${b.turn})`}>
        <rect x={-b.wide / 2} y="-14" width={b.wide} height="29" rx="3" fill={b.fill} {...line} strokeWidth={3} />
        <path d={`M${-b.wide / 2 + 10} -13 V14 M${-b.wide / 2 + 16} -13 V14`} {...line} strokeWidth={2} />{b.fill !== WHITE && <rect x={b.wide / 2 - 30} y="-5" width="18" height="10" rx="2" fill={WHITE} opacity=".85" />}
      </g>
    ))}
    <Person woman x={546} y={432} flip suit={MID} mouth="M6 -168 Q14 -156 21 -168" arms={<><Limb d="M20 -136 Q46 -124 58 -132" hand={[64, -134]} width={8} /><Limb d="M-19 -136 Q-42 -110 -22 -96" hand={[-20, -94]} width={8} /></>} />
    <Robot x={350} y={432} look={7} arms={<><Limb d="M-38 -104 Q-76 -128 -62 -164" hand={[-60, -171]} /><Limb d="M38 -104 Q62 -78 82 -100" hand={[86, -104]} /></>} />
    <g className="gq-page"><g transform="translate(456 292) rotate(7)">
      <rect x="-24" y="-34" width="56" height="74" fill={DEEP} opacity=".55" /><rect x="-29" y="-39" width="56" height="74" fill={WHITE} {...line} strokeWidth={3} />
      <path d="M-19 -26 H7 M-19 -14 H17 M-19 -4 H17 M-19 6 H11" {...line} strokeWidth={3} /><path d="M-3 21 L4 28 L18 13" fill="none" stroke={MID} strokeWidth="5" strokeLinecap="round" />
    </g></g>
    <g><path d="M322 34 H612 Q624 34 624 46 V112 Q624 124 612 124 H436 L398 158 L404 124 H322 Q310 124 310 112 V46 Q310 34 322 34Z" fill={WHITE} {...line} />
      <text {...word} x="467" y="73" fontSize="25">{w.bubble[0]}</text><text {...word} x="467" y="106" fontSize="25">{w.bubble[1]}</text></g>
  </>;
}

function NightShift() {
  return <>
    <rect width="640" height="480" fill={NIGHT} /><path d="M0 408 H640 V480 H0Z" fill={INK} />
    <path d="M84 284 L112 268 L302 346 H34Z" fill={LIGHT} opacity=".32" />
    <rect x="392" y="42" width="184" height="150" rx="4" fill="#134577" {...line} stroke={LIGHT} /><circle cx="508" cy="96" r="30" fill={WHITE} /><circle cx="496" cy="88" r="27" fill="#134577" />
    {[[420, 74], [448, 128], [548, 156], [428, 164], [470, 66]].map(([x, y], i) => <path key={i} className="gq-star" style={{ animationDelay: `${-i * .9}s` }} d={`M${x} ${y - 8} L${x + 2.4} ${y - 2.4} L${x + 8} ${y} L${x + 2.4} ${y + 2.4} L${x} ${y + 8} L${x - 2.4} ${y + 2.4} L${x - 8} ${y} L${x - 2.4} ${y - 2.4}Z`} fill={WHITE} />)}
    <path d="M484 42 V192 M392 117 H576" stroke={LIGHT} strokeWidth="4" />
    <g transform="translate(306 92)"><circle r="33" fill={PAPER} {...line} /><path d="M0 -26 V-22 M26 0 H22 M0 26 V22 M-26 0 H-22" {...line} strokeWidth={3} /><path d="M0 0 H15" {...line} /><path className="gq-hand" d="M0 0 V-22" {...line} strokeWidth={3} /><circle r="3.5" fill={INK} /></g>
    {/* the bed */}
    <path d="M598 232 V420 M352 338 V420" stroke={INK} strokeWidth="14" strokeLinecap="round" /><path d="M598 232 V420 M352 338 V420" stroke={MID} strokeWidth="7" strokeLinecap="round" />
    <path d="M356 352 H596 V394 H356Z" fill={DEEP} {...line} />
    <path d="M500 352 Q494 306 540 310 H584 Q600 330 590 352Z" fill={WHITE} {...line} />
    {/* the same man as in the other scenes, on his back: head to the right, nose up */}
    <g transform="translate(538 316) rotate(72) scale(-1.02 1.02) translate(0 178)">
      <path d="M-22 -200 Q-26 -156 2 -152 Q26 -154 24 -200Z" fill={PAPER} {...line} /><path d="M22 -188 Q38 -182 24 -176" fill={PAPER} {...line} strokeWidth={3.5} />
      <path d="M-3 -186 Q1 -181 5 -186 M11 -186 Q15 -181 19 -186" fill="none" {...line} strokeWidth={3} /><ellipse cx="14" cy="-166" rx="4" ry="3.5" fill={INK} /><path d="M-12 -182 q-8 2 -4 10" fill="none" {...line} strokeWidth={3} />
      <path d="M-26 -198 Q-22 -232 6 -234 Q-26 -240 -44 -212 Q-50 -200 -46 -190 Q-36 -206 -26 -198Z M-26 -198 Q-22 -232 6 -234 Q24 -222 26 -198Z" fill={MID} {...line} />
      <path d="M-27 -204 H27 V-194 H-27Z" fill={WHITE} {...line} strokeWidth={3} /><circle cx="-46" cy="-184" r="8" fill={WHITE} {...line} strokeWidth={3} />
    </g>
    <g className="gq-breath"><path d="M356 372 Q350 304 420 310 Q470 290 516 338 Q524 360 512 384 H356Z" fill={LIGHT} {...line} /><path d="M356 372 Q350 304 420 310 Q470 290 516 338 Q524 360 512 384 H356Z" fill="url(#gq-dots)" /><path d="M500 326 Q514 352 502 382" fill="none" {...line} /></g>
    <path d="M592 214 Q602 206 612 214 L618 230 H582Z" fill={DEEP} {...line} strokeWidth={3} /><ellipse cx="600" cy="231" rx="28" ry="5" fill={DEEP} {...line} strokeWidth={3} />
    {[0, 1, 2].map((i) => <text key={i} {...word} className="gq-z" style={{ animationDelay: `${-i * 1.2}s` }} x={506 - i * 24} y={280 - i * 26} fontSize={26 + i * 9} fill={WHITE}>Z</text>)}
    {/* the desk */}
    <Robot x={164} y={404} legs={false} look={6} arms={<><g className="gq-type"><Limb d="M-38 -104 Q-66 -76 -26 -70" color={MID} hand={[-20, -72]} /></g><g className="gq-type" style={{ animationDelay: "-.16s" }}><Limb d="M38 -104 Q66 -76 30 -70" color={MID} hand={[26, -72]} /></g></>} />
    <path d="M122 346 L130 322 H202 L210 346Z" fill={WHITE} {...line} strokeWidth={3} /><path d="M138 331 H196 M134 339 H200" {...line} strokeWidth={2.5} strokeDasharray="5 5" />
    <path d="M28 346 H302 V360 H28Z" fill={MID} {...line} /><path d="M44 360 V420 M286 360 V420" stroke={MID} strokeWidth="9" />
    {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={236 + (i % 2) * 4} y={337 - i * 9} width="50" height="8" fill={WHITE} {...line} strokeWidth={2.5} />)}
    <path d="M58 344 V290 L82 258" fill="none" stroke={LIGHT} strokeWidth="5" strokeLinecap="round" /><path d="M40 344 H76" stroke={LIGHT} strokeWidth="8" strokeLinecap="round" /><path d="M66 250 L88 236 L112 268 L84 284Z" fill={WHITE} {...line} strokeWidth={3} />
  </>;
}

function Trends({ w }: { w: ArtWords }) {
  const screen = (x: number, y: number, turn: number, i: number, children: ReactNode) => (
    <g transform={`translate(${x} ${y}) rotate(${turn})`}><g className="gq-bob" style={{ animationDelay: `${-i * 1.1}s` }}>
      <rect x="-76" y="-54" width="164" height="120" rx="12" fill={DEEP} opacity=".55" /><rect x="-82" y="-60" width="164" height="120" rx="12" fill={WHITE} {...line} /><path d="M-82 -40 H82" {...line} strokeWidth={3} />
      <g fill={INK}><circle cx="-70" cy="-50" r="3" /><circle cx="-60" cy="-50" r="3" /><circle cx="-50" cy="-50" r="3" /></g>{children}
    </g></g>
  );
  const heart = "M0 12 C-22 -4 -12 -18 0 -8 C12 -18 22 -4 0 12Z";
  return <>
    <rect width="640" height="480" fill={PAPER} />
    {Array.from({ length: 12 }, (_, i) => <path key={i} d="M320 262 L300 -260 H340Z" fill={LIGHT} opacity=".5" transform={`rotate(${i * 30} 320 262)`} />)}
    <ellipse cx="320" cy="452" rx="150" ry="16" fill={DEEP} opacity=".6" />
    {screen(120, 108, -6, 0, <><rect x="-68" y="-30" width="136" height="62" rx="6" fill={MID} {...line} strokeWidth={3} /><circle r="19" cy="1" fill={WHITE} {...line} strokeWidth={3} /><path d="M-6 -8 L11 1 L-6 10Z" fill={INK} /><path d="M-66 45 H22" stroke={INK} strokeWidth="5" strokeLinecap="round" /><circle cx="22" cy="45" r="6" fill={INK} /></>)}
    {screen(520, 108, 6, 1, <><rect x="-68" y="-30" width="80" height="78" rx="4" fill={LIGHT} {...line} strokeWidth={3} /><circle cx="-10" cy="-12" r="9" fill={WHITE} /><path d="M-66 46 L-38 8 L-18 30 L-6 18 L10 46Z" fill={DEEP} /><g transform="translate(45 -8)"><path d={heart} transform="scale(1.35)" fill={MID} {...line} strokeWidth={2.4} /></g><path d="M28 26 H64 M28 38 H54" {...line} strokeWidth={4} /></>)}
    {screen(112, 324, 5, 2, <><path d="M-20 28 V-20 L22 -28 V18" fill="none" {...line} strokeWidth={6} /><ellipse cx="-29" cy="30" rx="12" ry="9" fill={INK} /><ellipse cx="13" cy="20" rx="12" ry="9" fill={INK} /><path d="M46 38 V8 M58 38 V-10 M-58 38 V18 M-70 38 V26" stroke={MID} strokeWidth="7" strokeLinecap="round" /></>)}
    {screen(528, 324, -5, 3, <><path d="M-66 44 H66" {...line} strokeWidth={3} /><path className="gq-trend" pathLength={1} d="M-62 32 L-34 20 L-12 27 L14 0 L32 6 L58 -26" fill="none" stroke={MID} strokeWidth="8" strokeLinecap="round" strokeLinejoin="round" /><path d="M44 -28 L62 -30 L60 -12" fill="none" {...line} /><text {...word} x="-34" y="-8" fontSize="19">{w.trend}</text></>)}
    <Robot x={320} y={452} scale={1.12} back={<><Limb d="M-38 -104 C-70 -130 -70 -190 -98 -226" hand={[-101, -232]} /><Limb d="M38 -104 C70 -130 70 -190 98 -226" hand={[101, -232]} /></>}
      arms={<><Limb d="M-42 -74 Q-70 -56 -100 -86" hand={[-106, -90]} /><Limb d="M42 -74 Q70 -56 100 -86" hand={[106, -90]} /></>} />
    {[[232, 60], [398, 40], [318, 128]].map(([x, y], i) => <path key={i} className="gq-like" style={{ animationDelay: `${-i * 1.3}s` }} d={heart} transform={`translate(${x} ${y})`} fill={DEEP} />)}
  </>;
}

const RUN = <><Limb d="M-6 -76 Q-14 -44 -44 -46" width={12} /><path d="M-44 -58 L-38 -36 L-52 -32Z" fill={INK} {...line} strokeWidth={3} /><Limb d="M8 -76 Q44 -62 32 -14" width={12} /><path d="M24 -8 H52 L40 -20Z" fill={INK} {...line} strokeWidth={3} /></>;
const runArms = <><Limb d="M-26 -136 Q-58 -128 -52 -100" hand={[-50, -94]} /><Limb d="M27 -136 Q42 -104 66 -124" hand={[70, -128]} /></>;

function Race({ w }: { w: ArtWords }) {
  return <>
    <rect width="640" height="480" fill={LIGHT} /><path d="M0 250 Q120 214 250 244 T640 226 V480 H0Z" fill={MID} /><path d="M0 268 L640 316 V480 H0Z" fill={DEEP} />
    <path d="M30 304 L640 404" stroke={PAPER} strokeWidth="7" strokeDasharray="34 26" className="gq-road" />
    <g opacity=".9">{[[70, 96, .8], [250, 62, 1.1], [560, 74, .9]].map(([x, y, s], i) => <path key={i} transform={`translate(${x} ${y}) scale(${s})`} d="M-44 12 Q-48 -8 -24 -8 Q-14 -28 8 -16 Q36 -22 38 2 Q52 6 46 14Z" fill={WHITE} />)}</g>
    <g className="gq-jog"><Person x={52} y={296} scale={.42} legs={RUN} arms={runArms} tilt={8} mouth="M8 -164 Q14 -172 20 -164" /></g>
    <g className="gq-jog" style={{ animationDelay: "-.2s" }}><Person woman x={112} y={314} scale={.5} legs={RUN} arms={runArms} tilt={8} suit={MID} mouth="M8 -164 Q14 -172 20 -164" /></g>
    <g className="gq-jog" style={{ animationDelay: "-.35s" }}><Person x={184} y={340} scale={.6} legs={RUN} arms={runArms} tilt={10} mouth="M8 -164 Q14 -172 20 -164" /></g>
    {[[90, 190], [150, 204], [226, 186]].map(([x, y], i) => <path key={i} d={`M${x} ${y} l7 -12 M${x + 11} ${y + 5} l12 -7`} stroke={INK} strokeWidth="3" strokeLinecap="round" />)}
    {[178, 212, 250, 290, 332, 372].map((y, i) => <path key={y} className="gq-speed" style={{ animationDelay: `${-i * .13}s` }} d={`M${262 + (i % 3) * 18} ${y} H${356 - (i % 2) * 14}`} stroke={WHITE} strokeWidth="6" strokeLinecap="round" />)}
    {[[300, 404, 1], [336, 418, .8], [268, 414, .6]].map(([x, y, s], i) => <path key={i} transform={`translate(${x} ${y}) scale(${s})`} d="M-34 10 Q-40 -10 -18 -10 Q-8 -28 10 -14 Q32 -14 28 10Z" fill={PAPER} {...line} strokeWidth={3} />)}
    <g className="gq-dash">
      <Robot x={440} y={404} scale={1.08} tilt={13} look={8} legs={false}
        back={<><g className="gq-wheel"><ellipse cx="-4" cy="-10" rx="46" ry="26" fill={PAPER} opacity=".85" {...line} strokeWidth={3} /></g><path d="M-40 -12 Q-20 -34 8 -30 M-28 6 Q4 14 34 -4 M-14 -10 h24" fill="none" {...line} strokeWidth={4} /><path d="M26 6 H58 Q56 -10 38 -10Z M-52 -18 L-34 -38 L-26 -24Z" fill={INK} {...line} strokeWidth={3} /></>}
        arms={<><Limb d="M-38 -104 Q-78 -98 -72 -66" hand={[-70, -60]} /><Limb d="M36 -100 Q58 -64 74 -78" hand={[80, -82]} /></>} />
      <g transform="translate(556 306) rotate(-6)">{[0, 1, 2, 3, 4].map((i) => <rect key={i} x={-34 + (i % 2) * 5} y={6 - i * 12} width="66" height="11" fill={WHITE} {...line} strokeWidth={3} />)}
        <g transform="translate(20 -64) rotate(-7)"><rect x="-37" y="-17" width="74" height="33" rx="4" fill={WHITE} stroke={INK} strokeWidth="4" /><text {...word} y="9" fontSize="22">{w.done}</text></g></g>
    </g>
    {[[404, 118, -18], [352, 146, 14], [430, 84, 30]].map(([x, y, r], i) => <g key={i} className="gq-bob" style={{ animationDelay: `${-i * .8}s` }}><g transform={`translate(${x} ${y}) rotate(${r})`}><rect x="-13" y="-17" width="26" height="34" fill={WHITE} {...line} strokeWidth={3} /><path d="M-6 -8 H6 M-6 0 H6 M-6 8 H2" {...line} strokeWidth={2.4} /></g></g>)}
  </>;
}

const SCENES = [Departments, Memory, NightShift, Trends, Race];

export function EqualizerArt({ scene, words }: { scene: number; words: ArtWords }) {
  const Scene = SCENES[scene];
  return <svg viewBox="0 0 640 480" className="gq-art" aria-hidden="true" direction="ltr"><Scene w={words} /></svg>;
}
