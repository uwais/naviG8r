export function Mark({ size = 30 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <defs>
        <linearGradient id="n8g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2BC4B6" /><stop offset="1" stopColor="#0E8F86" /></linearGradient>
      </defs>
      <rect x="1" y="1" width="30" height="30" rx="8" fill="url(#n8g)" />
      {/* two linked handoff loops forming an 8 */}
      <circle cx="16" cy="10.6" r="4.6" fill="none" stroke="#fff" strokeWidth="2.4" />
      <circle cx="16" cy="21.4" r="4.6" fill="none" stroke="#fff" strokeWidth="2.4" />
      <circle cx="16" cy="16" r="1.9" fill="#0D1A2B" />
      <path d="M22.5 6.5 L26 6.5 L26 10" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity=".85" />
    </svg>
  );
}
export function Wordmark({ dark = true, size = 30 }: { dark?: boolean; size?: number }) {
  const c = dark ? '#FFFFFF' : '#0F1B2A';
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }} data-testid="wordmark">
      <Mark size={size} />
      <svg height={size * 0.72} viewBox="0 0 112 24" aria-label="NaviG8r">
        <text x="0" y="19" fontFamily="Inter, sans-serif" fontWeight="750" fontSize="21" letterSpacing="-0.4" fill={c}>Navi<tspan fill="#2BC4B6">G8</tspan>r</text>
      </svg>
    </span>
  );
}
