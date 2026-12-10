import Link from "next/link";

// Solid coloured summary tile: big number, label, round icon, "More Info" footer link.
const ICONS = {
  people: <><circle cx="9" cy="8" r="3.2" /><path d="M3 19c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" /><circle cx="17" cy="9" r="2.5" /><path d="M16 13.6c2.9.2 5 2.2 5 5.4" /></>,
  check: <><circle cx="12" cy="12" r="8.5" /><path d="m8 12.3 2.7 2.7L16.2 9.5" /></>,
  clock: <><circle cx="12" cy="12" r="8.5" /><path d="M12 7v5.2l3.4 2" /></>,
  cross: <><circle cx="12" cy="12" r="8.5" /><path d="m9 9 6 6M15 9l-6 6" /></>,
  hourglass: <><path d="M7 3.5h10M7 20.5h10" /><path d="M8 3.5c0 4.5 8 5 8 8.5s-8 4-8 8.5M16 3.5c0 4.5-8 5-8 8.5s8 4 8 8.5" /></>,
  exit: <><path d="M14 4h4.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H14" /><path d="M10 8l-4 4 4 4M6 12h10" /></>,
} as const;

export function StatTile({ color, icon, value, label, href }: {
  color: "purple" | "green" | "orange" | "pink" | "cyan" | "slate";
  icon: keyof typeof ICONS;
  value: number;
  label: string;
  href: string;
}) {
  return (
    <div className={`tile tile-${color}`}>
      <div className="tile-body">
        <div>
          <b className="tile-num">{value}</b>
          <span className="tile-label">{label}</span>
        </div>
        <span className="tile-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{ICONS[icon]}</svg>
        </span>
      </div>
      <Link href={href} className="tile-more">More Info <span aria-hidden="true">→</span></Link>
    </div>
  );
}
