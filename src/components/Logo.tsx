import { LOGO_MAP, LOGO_PIN, LOGO_VIEWBOX, LOGO_WAVE } from './logoPaths';

/** App logo. `animated`: the pin drops onto the map and keeps bobbing, the river flows, a ring pulses where the pin lands. */
export function Logo({ size = 96, animated = false }: { size?: number; animated?: boolean }) {
  return (
    <svg className={`logo ${animated ? 'logo-anim' : ''}`} viewBox={LOGO_VIEWBOX} width={size} height={size} role="img" aria-label="Bichhat Field Survey">
      <path className="logo-map" fill="#0b5d4b" fillRule="evenodd" d={LOGO_MAP} />
      <ellipse className="logo-ring" cx="512" cy="566" rx="70" ry="22" />
      <g className="logo-wave-clip">
        <path className="logo-wave" fill="#2b8cc4" fillRule="evenodd" d={LOGO_WAVE} />
      </g>
      <g className="logo-pin-drop">
        <path className="logo-pin" fill="#d64531" fillRule="evenodd" d={LOGO_PIN} />
      </g>
    </svg>
  );
}
