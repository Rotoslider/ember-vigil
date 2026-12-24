/** Tactical schematic of a MapDef: lanes, pads, open floor, gates and the Hearth. Empty maps show "Survey pending". */
import type { CSSProperties, VNode } from 'preact';
import type { MapDef } from '../../../core/types';
import { useUid } from '../../lib';

export function MapPreview({ map, class: cls }: { map: MapDef | null | undefined; class?: string }): VNode {
  const id = useUid('mp');
  const cells = map?.cells ?? [];
  if (!map || !cells.length) {
    return <div class={`ev-map ev-map--empty ${cls ?? ''}`}><span class="ev-t-label ev-t-mute">Survey pending</span></div>;
  }
  // crop to the platform
  let x0 = Infinity, x1 = -1, z0 = Infinity, z1 = -1;
  cells.forEach((row, z) => [...row].forEach((c, x) => {
    if (c !== '.') { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  }));
  let path = '', floor = '', pads = '', block = '', edge = '';
  const at = (x: number, z: number): string => cells[z]?.[x] ?? '.';
  for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
    const c = at(x, z);
    if (c === '.') continue;
    if (c === 'B') pads += `M${x + 0.17} ${z + 0.17}h.66v.66h-.66z`;
    else if (c === '#') block += `M${x + 0.08} ${z + 0.08}h.84v.84h-.84z`;
    else if (c === 'o') floor += `M${x + 0.04} ${z + 0.04}h.92v.92h-.92z`;
    else path += `M${x} ${z}h1v1h-1z`;
    if (at(x, z - 1) === '.') edge += `M${x} ${z}h1`;
    if (at(x, z + 1) === '.') edge += `M${x} ${z + 1}h1`;
    if (at(x - 1, z) === '.') edge += `M${x} ${z}v1`;
    if (at(x + 1, z) === '.') edge += `M${x + 1} ${z}v1`;
  }
  const pad = 1.6;
  const h = map.hearth;
  return (
    <div class={`ev-map ${cls ?? ''}`}>
      <svg viewBox={`${x0 - pad} ${z0 - pad} ${x1 - x0 + 1 + pad * 2} ${z1 - z0 + 1 + pad * 2}`} preserveAspectRatio="xMidYMid meet" aria-label={`Map of ${map.name}`}>
        <defs>
          <radialGradient id={`${id}-h`}><stop offset="0" stop-color="#fff3c9" /><stop offset="0.25" stop-color="#ffc24a" /><stop offset="0.6" stop-color="#ff7a24" stop-opacity="0.4" /><stop offset="1" stop-color="#ff7a24" stop-opacity="0" /></radialGradient>
        </defs>
        <path d={floor} class="ev-map__floor" /><path d={path} class="ev-map__path" /><path d={pads} class="ev-map__pad" /><path d={block} class="ev-map__block" />
        <path d={edge} class="ev-map__edge" />
        {(map.airLanes ?? []).map((l) => <polyline key={l.id} points={l.points.map((p) => `${p.x + 0.5},${p.z + 0.5}`).join(' ')} class="ev-map__air" />)}
        {h && <circle cx={h.x + 0.5} cy={h.z + 0.5} r="2.6" fill={`url(#${id}-h)`} class="ev-map__hearth" />}
        {map.exits.map((p) => <g key={`x${p.id}`} transform={`translate(${p.x + 0.5} ${p.z + 0.5})`} class="ev-map__exit"><path d="M-.55-.55.55.55M.55-.55-.55.55" /></g>)}
        {map.entrances.map((p, i) => (
          <g key={`e${p.id}`} transform={`translate(${p.x + 0.5} ${p.z + 0.5})`} class="ev-map__gate">
            <circle r="0.8" class="ev-map__ping" style={{ animationDelay: `${i * 0.5}s` } as CSSProperties} />
            <path d="M0-.8.8 0 0 .8-.8 0z" /><text y="0.3" text-anchor="middle" font-size="0.85">{p.id.slice(0, 1)}</text>
          </g>
        ))}
      </svg>
      <i class="ev-map__scan" />
    </div>
  );
}
