/** Animated field scene for the Home screen: sky, sun, drifting clouds, the embankment with houses and
 *  trees, a river with moving waves and a small boat. Purely decorative (hidden from screen readers). */
export function HeroBanner({ children }: { children?: React.ReactNode }) {
  return (
    <div className="hero">
      <svg className="hero-art" viewBox="0 0 400 170" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs>
          <linearGradient id="hb-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#0b5d4b" />
            <stop offset="0.55" stopColor="#1f8a6e" />
            <stop offset="1" stopColor="#7fd1b5" />
          </linearGradient>
          <linearGradient id="hb-river" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#3aa0d8" />
            <stop offset="1" stopColor="#1d5f9a" />
          </linearGradient>
        </defs>
        <rect width="400" height="170" fill="url(#hb-sky)" />
        <g className="hb-sun">
          <circle cx="335" cy="38" r="18" fill="#ffd166" />
          <circle cx="335" cy="38" r="27" fill="#ffd166" opacity="0.25" />
        </g>
        <g className="hb-cloud c1" fill="#fff" opacity="0.6">
          <ellipse cx="60" cy="34" rx="22" ry="9" /><ellipse cx="76" cy="29" rx="15" ry="10" /><ellipse cx="46" cy="31" rx="11" ry="7" />
        </g>
        <g className="hb-cloud c2" fill="#fff" opacity="0.7">
          <ellipse cx="210" cy="22" rx="18" ry="7" /><ellipse cx="223" cy="18" rx="12" ry="8" />
        </g>
        {/* far trees */}
        <g fill="#155e48">
          <circle cx="18" cy="104" r="14" /><circle cx="40" cy="100" r="17" /><circle cx="372" cy="102" r="16" /><circle cx="395" cy="106" r="13" />
        </g>
        {/* embankment */}
        <path d="M0 112 L120 104 Q200 98 280 104 L400 112 L400 134 L0 134 Z" fill="#c99a5b" />
        <path d="M0 112 L120 104 Q200 98 280 104 L400 112 L400 117 L280 109 Q200 103 120 109 L0 117 Z" fill="#7cb342" />
        {/* houses */}
        <g>
          <rect x="92" y="88" width="24" height="17" fill="#fff4e0" /><path d="M88 90 L104 77 L120 90 Z" fill="#b5542f" /><rect x="101" y="96" width="6" height="9" fill="#8d5a2b" />
          <rect x="250" y="90" width="20" height="14" fill="#fff4e0" /><path d="M246 92 L260 81 L274 92 Z" fill="#b5542f" />
        </g>
        {/* palm / trees on the embankment */}
        <g className="hb-tree">
          <rect x="164" y="80" width="3" height="22" fill="#6d4c2b" />
          <path d="M165 81 q-14 -2 -20 6 M165 81 q14 -3 20 5 M165 81 q-6 -10 -16 -10 M165 81 q8 -10 18 -8" stroke="#2e7d32" strokeWidth="5" fill="none" strokeLinecap="round" />
        </g>
        <g fill="#2e7d32"><circle cx="200" cy="94" r="9" /><circle cx="212" cy="96" r="7" /><rect x="203" y="98" width="2.5" height="6" fill="#6d4c2b" /></g>
        {/* river */}
        <rect x="0" y="132" width="400" height="38" fill="url(#hb-river)" />
        <g className="hb-waves" stroke="#bfe6ff" strokeWidth="2" fill="none" strokeLinecap="round" opacity="0.8">
          <path d="M-40 145 q10 -5 20 0 t20 0 t20 0 M60 158 q10 -5 20 0 t20 0 M170 147 q10 -5 20 0 t20 0 t20 0 M300 156 q10 -5 20 0 t20 0 M380 146 q10 -5 20 0 t20 0" />
        </g>
        <g className="hb-boat">
          <path d="M120 141 L160 141 L152 150 L128 150 Z" fill="#5d4037" />
          <rect x="139" y="124" width="2" height="17" fill="#3e2723" />
          <path d="M141 125 L156 139 L141 139 Z" fill="#fff8e1" />
        </g>
      </svg>
      <div className="hero-text">{children}</div>
    </div>
  );
}
