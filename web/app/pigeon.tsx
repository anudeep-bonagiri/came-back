// One pigeon per report. The red leg band marks a report that came back after a close.
export function Pigeon({ band, label }: { band: boolean; label?: string }) {
  return (
    <svg className="bird" viewBox="-58 -72 108 74" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <path d="M-6 -12 V0 M8 -12 V0" stroke="#14222E" strokeWidth="3" />
      {band && <rect x="3" y="-9" width="10" height="6" fill="#B02A06" />}
      <polygon points="-26,-36 -54,-20 -26,-20" fill="#14222E" />
      <ellipse cx="0" cy="-30" rx="30" ry="20" fill="#14222E" />
      <ellipse cx="-4" cy="-28" rx="17" ry="10" fill="#41576A" />
      <circle cx="22" cy="-56" r="12" fill="#14222E" />
      <polygon points="33,-59 45,-55 33,-51" fill="#7FA3BD" />
      <circle cx="25" cy="-58" r="3" fill="#F2F8FC" />
    </svg>
  );
}
