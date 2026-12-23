/** A small friendly stage: curtains, a spotlight and a star on its mark. Decorative. */
export function StageDoodle({ width = 220 }: { width?: number }) {
  return (
    <svg width={width} height={width * 0.55} viewBox="0 0 220 121" aria-hidden="true" focusable="false" style={{ display: "block" }}>
      {/* spotlight beam */}
      <path d="M110 4 L70 104 H150 Z" fill="var(--sun)" opacity=".35" />
      <circle cx="110" cy="6" r="6" fill="var(--sun)" />
      {/* stage floor */}
      <rect x="18" y="102" width="184" height="10" rx="5" fill="var(--ink)" opacity=".85" />
      <ellipse cx="110" cy="103" rx="36" ry="5" fill="var(--sun)" />
      {/* curtains */}
      <path d="M10 6 H70 C62 30 66 60 54 102 H22 C30 70 18 36 10 6 Z" fill="var(--accent)" />
      <path d="M210 6 H150 C158 30 154 60 166 102 H198 C190 70 202 36 210 6 Z" fill="var(--accent)" />
      <path d="M10 6 H210 V18 C190 26 170 18 150 24 C130 30 90 30 70 24 C50 18 30 26 10 18 Z" fill="var(--accent-lip)" />
      <path d="M40 30 C44 50 40 76 36 98" stroke="#fff" strokeOpacity=".35" strokeWidth="3" fill="none" strokeLinecap="round" />
      <path d="M180 30 C176 50 180 76 184 98" stroke="#fff" strokeOpacity=".35" strokeWidth="3" fill="none" strokeLinecap="round" />
      {/* star on its mark, with a music note */}
      <path d="M110 62 l6.5 13.2 14.5 2.1 -10.5 10.2 2.5 14.5 -13 -6.8 -13 6.8 2.5 -14.5 -10.5 -10.2 14.5 -2.1 z" fill="var(--teal)" />
      <circle cx="106" cy="83" r="1.8" fill="#fff" />
      <circle cx="114" cy="83" r="1.8" fill="#fff" />
      <path d="M106 89 q4 3.5 8 0" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" />
      <path d="M138 50 v14" stroke="var(--ink)" strokeWidth="3" strokeLinecap="round" />
      <path d="M138 50 q8 2 10 8" stroke="var(--ink)" strokeWidth="3" fill="none" strokeLinecap="round" />
      <ellipse cx="134.5" cy="65" rx="5" ry="3.8" fill="var(--ink)" transform="rotate(-20 134.5 65)" />
    </svg>
  );
}
