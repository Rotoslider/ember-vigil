/** Bottom centre: tower cards, Warden abilities, and the ribbon that explains the current placing/aiming mode. */
import type { CSSProperties, VNode } from 'preact';
import type { HudAbility, HudTowerOption } from '../../core/ui';
import { Keycap, KeyHint, Panel, RadialMeter, Tooltip, TooltipCard } from '../components';
import { AbilityIcon, DamageIcon, Icon, TowerIcon } from '../icons';
import { cx, fmtInt, useBridge } from '../lib';
import { Coach } from './Coach';
import { towerIntel } from './intel';
import { runAction } from './keys';
import { useHud } from './local';
import { PausedBanner } from './Overlays';

function TowerTip({ o }: { o: HudTowerOption }): VNode {
  const t = towerIntel(o);
  return (
    <div style={{ '--tone': o.color } as CSSProperties} class="ev-h-tiptower">
      <TooltipCard title={o.name} kicker={o.role} keycap={o.hotkey} icon={<TowerIcon kind={o.kind} />} aside={<><Icon name="flux" />{o.cost}</>}
        footer={!o.unlocked ? <><Icon name="lock" />Unlocked later in the campaign</> : !o.affordable ? <span class="ev-h-tiptower__poor">Not enough flux</span>
          : <><Keycap k="LMB" size="sm" />Place<Keycap k="shift" size="sm" />Keep placing</>}>
        <span>{t.description}</span>
        <div class="ev-h-tiptower__stats">
          {t.stats.map((s) => <span key={s.label}><Icon name={s.icon} /><small>{s.label}</small><b>{s.value}</b></span>)}
        </div>
        <div class="ev-h-tiptower__tags">
          {t.damageType && <span><DamageIcon type={t.damageType} />{t.damageType}</span>}
          {t.ground && <span><Icon name="ground" />Ground</span>}
          {t.air && <span><Icon name="air" />Air</span>}
        </div>
      </TooltipCard>
    </div>
  );
}

function TowerCard({ o, active, fund }: { o: HudTowerOption; active: boolean; fund: number }): VNode {
  const bridge = useBridge();
  return (
    <Tooltip content={<TowerTip o={o} />} disabled={active}>
      <button
        type="button" data-hud={`tower:${o.kind}`} aria-label={`${o.name}, ${o.cost} flux`} aria-pressed={active} aria-disabled={!o.unlocked || !o.affordable}
        class={cx('ev-h-card ev-cb ev-hit', active && 'is-active', o.unlocked && !o.affordable && 'is-poor', !o.unlocked && 'is-locked')}
        style={{ '--slot': o.color, '--fund': String(fund) } as CSSProperties}
        onPointerEnter={() => bridge.commands.uiSound('hover')}
        onClick={() => runAction(bridge, { do: 'build', kind: o.kind })}
      >
        <span class="ev-h-card__key">{o.hotkey}</span>
        <i class="ev-h-card__plinth" />
        {o.unlocked ? <TowerIcon kind={o.kind} class="ev-h-card__icon" /> : <Icon name="lock" class="ev-h-card__icon" />}
        <span class="ev-h-card__name">{o.name}</span>
        <span class="ev-h-card__cost">{o.unlocked ? <><Icon name="flux" />{fmtInt(o.cost)}</> : 'Locked'}</span>
        {o.unlocked && !o.affordable && <i class="ev-h-card__fund" />}
      </button>
    </Tooltip>
  );
}

function Ability({ a, active }: { a: HudAbility; active: boolean }): VNode {
  const bridge = useBridge();
  const cooling = a.unlocked && !a.ready;
  return (
    <Tooltip content={
      <TooltipCard title={a.name} kicker="Warden ability" keycap={a.hotkey} tone="amber" icon={<AbilityIcon kind={a.kind} />} aside={`${Math.round(a.cooldownTotal)} s`}
        footer={!a.unlocked ? <><Icon name="lock" />Unlocked later in the campaign</> : cooling ? `Ready in ${Math.ceil(a.cooldown)} s` : 'Ready'}>{a.description}</TooltipCard>}>
      <button type="button" data-hud={`ability:${a.kind}`} aria-label={a.name} aria-pressed={active} aria-disabled={!a.ready}
        class={cx('ev-h-abil ev-hit ev-tone-amber', active && 'is-active', cooling && 'is-cooling', a.ready && 'is-ready', !a.unlocked && 'is-locked')}
        onPointerEnter={() => bridge.commands.uiSound('hover')}
        onClick={() => runAction(bridge, { do: 'ability', kind: a.kind })}>
        <RadialMeter value={a.unlocked ? 1 - a.cooldown / Math.max(0.001, a.cooldownTotal) : 0} size={3.5} thickness={0.1875} tone="amber" pie>
          {a.unlocked ? <AbilityIcon kind={a.kind} size={1.75} /> : <Icon name="lock" size={1.25} />}
          {cooling && <b class="ev-h-abil__cd ev-t-num">{Math.ceil(a.cooldown)}</b>}
        </RadialMeter>
        {active && <i class="ev-h-abil__aim" />}
        <span class="ev-h-abil__name">{a.name}</span>
        <span class="ev-h-abil__key">{a.hotkey}</span>
      </button>
    </Tooltip>
  );
}

/** What the next click on the battlefield will do. */
function ModeRibbon(): VNode | null {
  const bridge = useBridge();
  const m = useHud((h) => {
    const t = h.placing ? h.buildMenu.find((b) => b.kind === h.placing) : undefined;
    const a = h.aiming ? h.abilities.find((b) => b.kind === h.aiming) : undefined;
    return t ? { kind: 'place' as const, name: t.name, color: t.color, tower: t.kind, ability: null } : a ? { kind: 'aim' as const, name: a.name, color: '#ffb43c', tower: null, ability: a.kind } : null;
  });
  if (!m) return null;
  return (
    <div class="ev-h-mode ev-cb" style={{ '--slot': m.color } as CSSProperties} key={m.name}>
      <span class="ev-h-mode__icon">{m.tower ? <TowerIcon kind={m.tower} /> : m.ability && <AbilityIcon kind={m.ability} />}</span>
      <span class="ev-h-mode__name"><small>{m.kind === 'place' ? 'Placing' : 'Aiming'}</small>{m.name}</span>
      <i class="ev-vrule" />
      <KeyHint k="LMB" label={m.kind === 'place' ? 'Place' : m.ability === 'orbital_lance' ? 'Fire, drag to turn' : 'Fire'} />
      {m.kind === 'place' && <KeyHint k="shift" label="Keep placing" />}
      <KeyHint k="Esc" label="Cancel" onClick={() => runAction(bridge, { do: 'cancel' })} />
    </div>
  );
}

export function BuildBar(): VNode {
  const { menu, placing, aiming, flux } = useHud((h) => ({ menu: h.buildMenu, placing: h.placing, aiming: h.aiming, flux: h.buildMenu.some((b) => b.unlocked && !b.affordable) ? h.flux : 0 }));
  // tenths are invisible in a cooldown ring this size; whole-second text + quarter-second sweep is plenty
  const abilities = useHud((h) => h.abilities.map((a) => ({ ...a, cooldown: Math.ceil(a.cooldown * 4) / 4 })));
  return (
    <div class="ev-h-build" data-hud-block="">
      <PausedBanner />
      <Coach />
      <ModeRibbon />
      <Panel variant="glass" cut="lg" corners="top" pad="none" class="ev-h-build__panel" reveal={3}>
        <div class="ev-h-build__row">
          <div class="ev-h-build__cards">
            {menu.map((o) => <TowerCard key={o.kind} o={o} active={placing === o.kind} fund={o.affordable ? 1 : Math.min(1, flux / Math.max(1, o.cost))} />)}
          </div>
          {abilities.length > 0 && <i class="ev-vrule" />}
          <div class="ev-h-build__abil">{abilities.map((a) => <Ability key={a.kind} a={a} active={aiming === a.kind} />)}</div>
        </div>
      </Panel>
    </div>
  );
}
