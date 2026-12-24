/**
 * Chorus icons — one silhouette per EnemyKind. Walkers are seen from above (head up), with rigid
 * angular legs; hoverers hang tendrils; flyers spread crystal wings; bosses read as architecture.
 *   <EnemyIcon kind="husk" />   (colour: violet tone by default in HUD previews)
 */
import type { VNode } from 'preact';
import type { EnemyKind } from '../../core/types';
import { L, MIRROR, R, Svg, T } from './Icon';
import type { IconProps } from './Icon';

/** Draw `children` and their mirror image. */
function Sym({ children }: { children: VNode | VNode[] }): VNode {
  return (
    <>
      {children}
      <g transform={MIRROR}>{children}</g>
    </>
  );
}
const leg = { ...L, 'stroke-width': 1.4, 'stroke-linejoin': 'miter' } as const;

const ENEMY_GLYPHS: Record<EnemyKind, () => VNode> = {
  // small, six thin legs, mandibles
  skitter: () => (
    <>
      <path fill-rule="evenodd" d="M12 5.2 14.6 8.8v5L12 18.3 9.4 13.8v-5zM12 9.6l-1.1 1.7 1.1 1.7 1.1-1.7z" />
      <Sym>
        <path d="M13.1 5.6 14.3 3" {...leg} stroke-width="1.2" />
        <path d="M14.6 8.9 18.2 6.8l1.8 1.7M14.8 11.6h4l1.7 2.2M14.3 14.4l3 2.4.6 3.2" {...leg} />
      </Sym>
    </>
  ),
  // medium, four legs, shield-shaped thorax with a crystal
  thrall: () => (
    <>
      <path d="M12 2.3 14.2 4.3V7H9.8V4.3z" />
      <path fill-rule="evenodd" d="M8.3 8h7.4l1.6 3.2-1.6 6.3H8.3L6.7 11.2zM12 10l-1.6 2.7L12 15.4l1.6-2.7z" />
      <path d="M10.2 18.3h3.6L12 22z" />
      <Sym>
        <path d="M16.8 9.7 20.3 8l1.7 3.3M16.2 15.2l3.5 1.9.5 3.7" {...leg} stroke-width="1.7" />
      </Sym>
    </>
  ),
  // large, slow, three overlapping armour plates, six stub legs
  husk: () => (
    <>
      <path d="M12 2.5 17 4.3 18.7 8H5.3L7 4.3z" />
      <path d="M4.9 9h14.2l.6 1.2-.8 4.6H5.1l-.8-4.6z" />
      <path d="M5.4 15.8h13.2l-.4 2-3.7 3.7h-5l-3.7-3.7z" />
      <Sym>
        <path d="M19.3 6.8 21.8 5.6M20.2 12h2.5M18.8 18.2l2.4 1.7" {...leg} stroke-width="2" />
      </Sym>
    </>
  ),
  // raptor runner seen side-on, leaning into the sprint
  dart: () => (
    <>
      <path fill-rule="evenodd" d="M22.5 8.8 18.3 5.7l-5.3.5-5.5 3.1L1.5 7.5l4 5 5 1.9 5.3-1.6 2.7-2.3zM17.8 7.3l-1.5.6 1.6.8z" />
      <path d="M10.8 14.2 9.2 17.5l3 1.5-1 3M14.8 13.4l2.3 3-1.8 2.4 1.9 3.2" {...leg} stroke-width="1.6" />
      <path d="M1.5 14.5h3.3M2.8 17.5h2.7" {...T} opacity="0.6" />
    </>
  ),
  // walker under a projected shield dome
  warder: () => (
    <>
      <path d="M2.5 14.5a9.5 9.5 0 0 1 19 0z" opacity="0.2" />
      <path d="M2.5 14.5a9.5 9.5 0 0 1 19 0" {...L} stroke-width="1.7" />
      <path d="M5.5 9.5 7.5 11M18.5 9.5 16.5 11M12 5v2" {...T} opacity="0.7" />
      <path fill-rule="evenodd" d="M12 8.8 15 10.8l1 3.9-2 3.1h-4l-2-3.1 1-3.9zM12 11.7a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z" />
      <Sym>
        <path d="M15.8 15.8 18.3 17.3l.3 2.9M14.3 18.3l1.3 1.9-.2 2" {...leg} />
      </Sym>
    </>
  ),
  // floating jelly-crystal bell with a mending cross and tendrils
  mender: () => (
    <>
      <path fill-rule="evenodd" d="M4.5 12.3a7.5 7.5 0 0 1 15 0v1.2h-15zM11.1 5.8v2.1H9v1.8h2.1v2.1h1.8V9.7H15V7.9h-2.1V5.8z" />
      <path d="M7.3 15.2c0 2 1.5 2.6 1.5 4.5 0 1.2-.7 1.5-.8 2.8M12 15.2c1 1.8-1 3.2 0 5 .4.8.2 1.5 0 2.3M16.7 15.2c0 2-1.5 2.6-1.5 4.5 0 1.2.7 1.5.8 2.8" {...R} stroke-width="1.4" />
    </>
  ),
  // sleek stalker, half its body still cloaked
  shade: () => (
    <>
      <path d="M12 2.3V21.5L8.8 16.8l-1-8.2z" />
      <path d="M12 2.3 16.2 8.6l-1 8.2L12 21.5" {...T} stroke-width="1.3" stroke-dasharray="1.9 1.6" />
      <path d="M8 9.2 4.7 7.6 3.2 10.3M8.3 14.8 5.3 16.4l-.5 3.3" {...leg} stroke-width="1.5" />
      <path d="M16 9.2l3.3-1.6 1.5 2.7M15.7 14.8l3 1.6.5 3.3" {...T} stroke-width="1.3" stroke-dasharray="1.9 1.6" opacity="0.75" />
    </>
  ),
  // bloated egg-sac abdomen full of skitters
  brood: () => (
    <>
      <path d="M12 1.8 14.4 3.8V6.6H9.6V3.8z" />
      <path fill-rule="evenodd" d="M12 7.3a7.4 7.4 0 1 1 0 14.8 7.4 7.4 0 0 1 0-14.8zM9.3 11a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zm5.4 0a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zM12 15a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zm-4.2 1.3a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2zm8.4 0a1.1 1.1 0 1 0 0 2.2 1.1 1.1 0 0 0 0-2.2z" />
      <Sym>
        <path d="M14.6 5.8 18 4.5l1.6 2M19 11l2.7-1.2M18.3 19.3l2.2 2" {...leg} />
      </Sym>
    </>
  ),
  // small flyer: four crystal shard wings
  wisp: () => (
    <>
      <path d="M12 7.5 13.5 12 12 17.5 10.5 12z" />
      <Sym>
        <path d="M13.7 10.5 21.5 3.3 18.3 12.3z" opacity="0.9" />
        <path d="M13.6 13.4 19.7 19.8 13.2 16.7z" opacity="0.6" />
      </Sym>
    </>
  ),
  // ray-shaped armoured glider
  manta: () => (
    <>
      <path fill-rule="evenodd" d="M12 2.5c1.5 0 2.6 1.5 3.5 3 2.3 1 5.3 2.2 7.3 5.8-3-.9-5.6-.5-7.6 1.1l-1.5 2-.9 3.9h-1.6l-.9-3.9-1.5-2c-2-1.6-4.6-2-7.6-1.1 2-3.6 5-4.8 7.3-5.8.9-1.5 2-3 3.5-3zM10.3 7.2l-.9 2.1h1.8zm3.4 0-.9 2.1h1.8z" />
      <path d="M12 18.5v4" {...T} stroke-width="1.3" />
    </>
  ),
  // towering four-legged hulk seen head-on
  crusher: () => (
    <>
      <path fill-rule="evenodd" d="M4.8 5 8 2.3h8L19.2 5l1.5 5-1.5 4.2H4.8L3.3 10zM12 5.3 9.8 8.5 12 11.7l2.2-3.2z" />
      <path d="M4.3 15h5.4v5.5l.8 1.2H3.5l.8-1.2zM14.3 15h5.4v5.5l.8 1.2h-7l.8-1.2z" />
      <path d="M10.5 15h1.3v4.8h-1.3zM12.2 15h1.3v4.8h-1.3z" opacity="0.55" />
    </>
  ),
  // hovering hex crystal broadcasting static
  hexer: () => (
    <>
      <path fill-rule="evenodd" d="M12 2 17.2 5v6L12 14 6.8 11V5zM12 5.3 9.7 6.6v2.8L12 10.7l2.3-1.3V6.6z" />
      <path d="M9 15.3 7.5 17.8 9 19.8 7.5 22.3M12 15.8v2.3l1.3 1.5L12 21.2v1.6M15 15.3l1.5 2.5-1.5 2 1.5 2.5" {...T} stroke-width="1.4" />
      <Sym>
        <path d="M20 4.5l1.7 1.7L20 8l1.7 1.7L20 11.5" {...T} stroke-width="1.3" opacity="0.7" />
      </Sym>
    </>
  ),
  // segmented drill-worm bursting from the ground
  burrower: () => (
    <>
      <path d="M12 1.5 14.3 5.8H9.7z" />
      <path d="M9.3 6.8h5.4l1.9 3.7H7.4z" />
      <path d="M7 11.5h10l.3.6-1 5.4H7.7l-1-5.4z" />
      <path d="M1.5 21.8 5.3 18.3h13.4l3.8 3.5z" opacity="0.6" />
      <path d="M3.5 13.5 5 12.4l1.1 1.5-1.5 1.1zM19.3 12.3l1.6.5-.5 1.6-1.6-.5zM20.5 16.2l1.2.3-.3 1.2-1.2-.3z" opacity="0.75" />
    </>
  ),
  // boss: cathedral-organ crystal spires on a six-legged body
  cantor: () => (
    <>
      <path d="M10.9 14V3.8L12 1.5l1.1 2.3V14z" />
      <Sym>
        <path d="M13.8 14V6.8l1.1-2.2L16 6.8V14zM16.7 14V9.8l1.1-2.2 1.1 2.2V14z" />
        <path d="M19.3 16.8l3 1.6v2.8M17.7 18.8l2 2.7M15.5 19v3.2" {...leg} stroke-width="1.5" />
      </Sym>
      <path d="M3.8 14.8h16.4L18.7 18.5H5.3z" />
    </>
  ),
  // flying boss: halo crystal and six wings
  seraph: () => (
    <>
      <ellipse cx="12" cy="3.3" rx="3.7" ry="1.3" {...T} stroke-width="1.4" />
      <path d="M12 5.8 13.7 10 12 22 10.3 10z" />
      <Sym>
        <path d="M13.6 9.3c3-1 5.8-3.3 8.2-6.5-.4 4.7-3 7.8-7.7 9.2z" />
        <path d="M14 12.8c2.8.3 5.6-.1 8.5-1.6-1.8 3.2-4.8 4.6-8.9 4.1z" opacity="0.8" />
        <path d="M13.4 16.3c2 .8 3.8 2.4 5.3 5-2.9-.6-4.8-1.9-5.8-3.4z" opacity="0.6" />
      </Sym>
    </>
  ),
};

export interface EnemyIconProps extends IconProps {
  kind: EnemyKind;
}

export function EnemyIcon({ kind, ...rest }: EnemyIconProps): VNode {
  return <Svg {...rest}>{ENEMY_GLYPHS[kind]()}</Svg>;
}
