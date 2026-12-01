// A simple map of Alabama for the We buy page: Lineville with a shaded circle
// for "about an hour's drive", and the three cities Todd sometimes meets in.
// The outline is a hand-simplified sketch of the state line and the circle is
// about 45 miles as the crow flies: a picture of the idea, not a survey.
// Positions: x = (longitude + 88.75) × cos(32.7°) × 110, y = (35.25 − latitude) × 110.

const OUTLINE =
  "M50.9 26.4 L106.5 27.5 L180.5 28.6 L290.7 29.7 L298.1 71.5 L307.3 126.5 L315.7 176.0 L324.9 231.0 L330.5 261.8 L336.0 276.1 L341.6 291.5 L349.0 308.0 L350.8 324.5 L346.2 337.7 L341.6 352.0 L342.5 371.8 L335.1 383.9 L337.9 403.7 L342.5 418.0 L337.9 436.7 L344.3 456.5 L347.1 467.5 L254.6 467.5 L162.0 467.5 L106.5 467.5 L103.7 481.8 L111.1 495.0 L122.2 509.3 L125.0 524.7 L118.5 535.7 L113.9 546.7 L92.6 550.0 L67.6 552.2 L75.9 544.5 L78.7 531.3 L77.8 511.5 L69.4 501.6 L62.9 517.0 L59.2 537.9 L56.5 543.4 L41.7 537.9 L32.4 536.8 L29.6 478.5 L27.8 420.2 L25.9 369.6 L29.6 332.2 L33.3 293.7 L38.9 239.8 L44.4 192.5 L46.3 166.1 L50.0 134.2 L54.6 73.7 L60.2 39.6 Z";

const LINEVILLE = { x: 277.3, y: 213.3 };
const HOUR_RADIUS = 71.7;
const MEET_UPS: { name: string; x: number; y: number; side: "left" | "right" }[] = [
  { name: "Huntsville", x: 200.3, y: 57.2, side: "left" },
  { name: "Birmingham", x: 180.3, y: 190.2, side: "left" },
  { name: "Tuscaloosa", x: 109.3, y: 224.4, side: "right" },
];

export default function LinevilleMap({ className = "" }: { className?: string }) {
  return (
    <figure className={className}>
      <svg viewBox="0 0 389 578" role="img" aria-labelledby="lineville-map-title lineville-map-desc" className="w-full h-auto">
        <title id="lineville-map-title">Where I travel to buy</title>
        <desc id="lineville-map-desc">
          A map of Alabama with Lineville marked in the east-central part of the state and a shaded circle around it for about an hour&apos;s drive. Huntsville, Birmingham and Tuscaloosa are marked as occasional meet-up places.
        </desc>
        <path d={OUTLINE} className="fill-brand-yellow-light stroke-brand-ink" strokeWidth={2.5} strokeLinejoin="round" />
        <circle cx={LINEVILLE.x} cy={LINEVILLE.y} r={HOUR_RADIUS} className="fill-brand-yellow-dark/50 stroke-brand-ink" strokeWidth={1.5} strokeDasharray="5 4" />
        {MEET_UPS.map((m) => (
          <g key={m.name}>
            <circle cx={m.x} cy={m.y} r={4} className="fill-brand-paper stroke-brand-ink" strokeWidth={2} />
            <text x={m.side === "left" ? m.x - 8 : m.x + 8} y={m.y + 4.5} textAnchor={m.side === "left" ? "end" : "start"} fontSize={13} className="fill-brand-ink font-sans">
              {m.name}
            </text>
          </g>
        ))}
        <circle cx={LINEVILLE.x} cy={LINEVILLE.y} r={5} className="fill-brand-ink" />
        <text x={LINEVILLE.x} y={LINEVILLE.y - 10} textAnchor="middle" fontSize={15} fontWeight={700} className="fill-brand-ink font-sans">
          Lineville
        </text>
      </svg>
      <figcaption className="mt-3 text-sm text-brand-ink/70 leading-snug">
        Shaded: roughly an hour&apos;s drive from Lineville. Open dots: places I can sometimes meet.
      </figcaption>
    </figure>
  );
}
