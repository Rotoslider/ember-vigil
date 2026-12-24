/**
 * Tower icons — one recognisable silhouette per TowerKind, drawn side-on (as the unit looks on its
 * pad) except Stasis and the drone, which read better from above.
 *   <TowerIcon kind="rail" />   — colour with the tower's signature colour: style={{ color: opt.color }}
 */
import type { VNode } from 'preact';
import type { TowerKind } from '../../core/types';
import { L, Svg, T } from './Icon';
import type { IconProps } from './Icon';

const TOWER_GLYPHS: Record<TowerKind, () => VNode> = {
  // twin autocannon turret on a swivel ring
  sentry: () => (
    <>
      <path d="M4.5 21.5 6.5 18h11l2 3.5z" />
      <path d="M7.5 17.2h9" {...L} stroke-width="1.2" opacity="0.6" />
      <path fill-rule="evenodd" d="M6.5 16.5V10.5L9 8h5.5l2 2v6.5zM10.3 10.8a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z" />
      <path d="M17.3 9.3H23v2h-5.7zM17.3 12.7H23v2h-5.7z" />
      <path d="M9.5 7V5h4v2z" opacity="0.65" />
    </>
  ),
  // squat thrower: tank body, fuel bottles, nozzle, flame
  scorch: () => (
    <>
      <path d="M2.5 21.5 4 18.5h9.5l1.5 3z" />
      <path d="M4 17.7v-3.2a2.5 2.5 0 0 1 2.5-2.5h4.5a2.5 2.5 0 0 1 2.5 2.5v3.2z" />
      <path d="M4.7 11V7.7a1.2 1.2 0 0 1 2.4 0V11zM8 11V6a1.2 1.2 0 0 1 2.4 0v5z" opacity="0.65" />
      <path d="M14.3 13.5h2.7l1 1v1l-1 1h-2.7z" />
      <path d="M18.7 15.8c-.3-1.7 1.3-2.8 1.2-5.6-.1-1.3-.5-2.4-1.2-3.4 2.7 1.5 4.6 4.3 4.2 7.2-.3 2.3-1.7 3.5-2.7 3.5-.8 0-1.4-.7-1.5-1.7z" />
    </>
  ),
  // tall focusing spire: lens in a gimbal fork, capacitor rings, beam
  lance: () => (
    <>
      <path d="M7.5 21.5 9 19h6l1.5 2.5z" />
      <path d="M10.5 18.3v-1.8h3v1.8zM10.5 15.7v-1.8h3v1.8zM10.5 13.1v-1.3h3v1.3z" />
      <path d="M7.5 11V6L9 4.5V9.5h6V4.5L16.5 6v5z" />
      <path d="M12 2.5 14 5.5 12 8.5 10 5.5z" />
      <path d="M15.3 4 22 1.5" {...L} stroke-width="1.9" />
      <path d="M17.5 6.5 21 6M4.5 3.5l3 1.2" {...T} opacity="0.55" />
    </>
  ),
  // top view: three curved arms around a suspended ring and orb
  stasis: () => {
    const arm = 'M12 1.5a10.5 10.5 0 0 1 8.2 3.9L17.9 7.3A7.5 7.5 0 0 0 12 4.5z';
    return (
      <>
        <path d={arm} />
        <path d={arm} transform="rotate(120 12 12)" />
        <path d={arm} transform="rotate(240 12 12)" />
        <circle cx="12" cy="12" r="5" {...T} stroke-width="1.3" stroke-dasharray="2.2 1.7" opacity="0.75" />
        <circle cx="12" cy="12" r="2.4" />
      </>
    );
  },
  // long twin-rail barrel on a counterweighted mount
  rail: () => (
    <>
      <path d="M3.5 21.5 5 18.5h8l1.5 3z" />
      <path d="M6.5 18 8 14.5h2.5L12 18z" />
      <g transform="rotate(-24 8.5 13)">
        <path d="M2.5 10h6.5v6H2.5z" />
        <path d="M9 10.4h14v1.7H9zM9 13.9h14v1.7H9z" />
        <path d="M12 12.1h1.2v1.8H12zM15.5 12.1h1.2v1.8h-1.2zM19 12.1h1.2v1.8H19z" opacity="0.6" />
      </g>
    </>
  ),
  // pile-driver hammer in a tripod frame, ground ripples
  quake: () => (
    <>
      <path d="M11.3 3.5 5.5 18.5M12.7 3.5l5.8 15" {...L} stroke-width="1.7" />
      <path d="M10 1.5h4v2.8h-4z" />
      <path d="M11.3 4.5h1.4v3.3h-1.4z" opacity="0.7" />
      <path d="M9.2 7.8h5.6v6.7H9.2z" />
      <path d="M7.5 15.8h9v1.9h-9z" />
      <ellipse cx="12" cy="20.7" rx="10.3" ry="1.9" {...T} stroke-width="1.3" opacity="0.9" />
      <ellipse cx="12" cy="20.7" rx="5.5" ry="0.9" {...T} stroke-width="1.1" opacity="0.55" />
    </>
  ),
  // stubby wide-bore tube on a carriage, lobbed shell
  mortar: () => (
    <>
      <path d="M2.5 21.5 4 18.5h11.5l1.5 3z" />
      <circle cx="9.5" cy="16" r="3" />
      <g transform="rotate(32 9.5 16)">
        <path d="M6.3 5.5h6.4V16H6.3z" />
        <path d="M5.5 3.3h8v1.8h-8z" />
      </g>
      <path d="M16.8 4.3c3 .7 4.7 3.2 5 7.2" {...T} stroke-width="1.4" stroke-dasharray="1.7 1.7" />
      <circle cx="21.7" cy="14.2" r="1.5" />
    </>
  ),
  // missile cell pod on an elevating arm, one bird away
  javelin: () => (
    <>
      <path d="M4.5 21.5 6 18.8h7l1.5 2.7z" />
      <path d="M8.3 18.3 9 14.5h2l.7 3.8z" />
      <g transform="rotate(-24 9.5 10.5)">
        <path fill-rule="evenodd" d="M2.5 6h14v9h-14zM4.3 7.5v2.4h2.9V7.5zM8.1 7.5v2.4H11V7.5zM11.9 7.5v2.4h2.9V7.5zM4.3 11.1v2.4h2.9v-2.4zM8.1 11.1v2.4H11v-2.4zM11.9 11.1v2.4h2.9v-2.4z" />
      </g>
      <path d="M22.5 1.5 21.7 7l-1.5-1.3-2.2 2.4-1.2-1.1 2.2-2.4-1.6-1.3z" />
      <path d="M16 9.8l-1.5 1.6" {...T} stroke-width="1.3" opacity="0.6" />
    </>
  ),
  // tesla coil: stacked toroids on an insulator, arcs
  arc: () => (
    <>
      <path d="M6.5 21.5 8 19h8l1.5 2.5z" />
      <path d="M10.9 9h2.2v10h-2.2z" />
      <ellipse cx="12" cy="16.3" rx="5.3" ry="1.5" />
      <ellipse cx="12" cy="13" rx="4.2" ry="1.4" />
      <ellipse cx="12" cy="9.9" rx="3.1" ry="1.3" />
      <circle cx="12" cy="5.5" r="2.5" />
      <path d="M15.3 4.5 18 2.5l-.5 3 3.5-1.5M8.7 4.5 6 2.5l.5 3L3 4" {...T} stroke-width="1.3" stroke-linejoin="bevel" />
    </>
  ),
  // comms mast: dish, feed horn, signal arcs
  beacon: () => (
    <>
      <path d="M7.5 21.5 9 19h6l1.5 2.5z" />
      <path d="M11.2 10.5h1.6V19h-1.6z" />
      <path d="M9 16.5l3-2.5 3 2.5" {...T} stroke-width="1.2" opacity="0.65" />
      <g transform="rotate(-32 12 9)">
        <path d="M6.5 8.5a5.5 5.5 0 0 0 11 0z" />
        <path d="M12 8.5V4.3" {...T} stroke-width="1.3" />
        <circle cx="12" cy="3.6" r="1.2" />
      </g>
      <path d="M16.5 3a5.5 5.5 0 0 1 4 4.3M17.8 .8A8.3 8.3 0 0 1 22.9 6" {...T} stroke-width="1.3" opacity="0.7" />
    </>
  ),
  // hangar pad with a quad-fan drone lifting off
  dronebay: () => (
    <>
      <path fill-rule="evenodd" d="M2 21.5 4.5 17.5h15L22 21.5zM9 19v1h6v-1z" />
      <path d="M12 14v2.5" {...T} stroke-width="1.3" stroke-dasharray="1.2 1.2" opacity="0.7" />
      <path d="M7 4.5 17 12M17 4.5 7 12" {...L} stroke-width="1.5" />
      <path d="M12 5.3 14.3 8.25 12 11.2 9.7 8.25z" />
      <circle cx="6.3" cy="4.2" r="2.6" {...T} stroke-width="1.3" />
      <circle cx="17.7" cy="4.2" r="2.6" {...T} stroke-width="1.3" />
      <circle cx="6.3" cy="12.3" r="2.6" {...T} stroke-width="1.3" />
      <circle cx="17.7" cy="12.3" r="2.6" {...T} stroke-width="1.3" />
    </>
  ),
};

export interface TowerIconProps extends IconProps {
  kind: TowerKind;
}

export function TowerIcon({ kind, ...rest }: TowerIconProps): VNode {
  return <Svg {...rest}>{TOWER_GLYPHS[kind]()}</Svg>;
}
