# VIGIL OS — UI foundation

Preact + `@preact/signals`. The UI talks only to `UiBridge` (`src/core/ui.ts`): no sim, three.js or audio imports.

```ts
import { mountUi } from './ui';
const unmount = mountUi(rootElement, bridge);      // root: a full-viewport element above the canvas
setUiScale(1.15);                                  // optional user scale, 0.75–1.5
```

| Path | What |
|---|---|
| `theme/` | `tokens.css` (variables), `base.css` (reset, type, layout utilities, cut-corner recipe), `animations.css`, `fx.css`, `fonts.ts`; TS mirror in `tokens.ts` |
| `components/` | component library | 
| `icons/` | SVG icon set |
| `lib/` | hooks, bridge access, formatting, overlays, navigation memory |
| `App.tsx` | router with cross-fade; `screens/index.ts` maps `Screen` → component, `mission` → `hud/Hud.tsx` |
| `hud/`, `screens/` | the in-mission HUD and the menu screens, each with its own README |
| `dev/` | `createMockBridge()`, gallery, painted backdrop |

## Dev page
`/dev/ui.html?screen=<Screen>&state=<variant>`, `/dev/ui.html?screen=gallery&tab=controls|data|icons|portraits|overlays`
- `&bg=fake|world|none` (`world` = the real 3D scene, slower; also `&biome=…`), `&freeze=1`, `&fx=0`, `&scale=1.2`, `&log=1`
- Variants: mission `build prewave boss danger paused early`; debrief `defeat`; loading `mission`; expansions `failed writing`; any screen `fresh` (new profile), `offline` (AI down) or `unset` (no service chosen); services `unset online locked refused elsewhere old`; settings and mission `integrated software` (the graphics device)
- `window.__dev.mock` exposes `bridge`, `say(speaker, text, kind?)`, `alert(text, level?)`, `calls`
- Screenshots: use `--wait 2000`; glass only frosts about 0.9 s after a screen appears.

## Tokens and rules
- **Sizes in `rem`**: 1rem = 16 px at 1080p and 32 px at 4K (`--u` is one design pixel). Hairlines use `--hair` / `--hair-2`. Never use raw px.
- Spacing `--sp-1…8`, type `--fs-micro…hero`, cuts `--cut-xs…xl`, control heights `--h-sm|md|lg`, motion `--t-fast|med|slow` with `--ease-out|in|in-out|snap`, layers `--z-*`.
- **Tones**: `cyan` Warden · `amber` Ember/flux/warnings · `violet` Chorus · `red` danger · `green` success/ATLAS · `steel` neutral. Use the `tone` prop or class `ev-tone-X`; inside, use `var(--tone)`, `--tone-hi`, `-mid`, `-lo`, `-deep`, `-ink` (text on a solid fill). TS: `SPEAKERS`, `DAMAGE_TONE`, `LEVEL_TONE`, `MEDAL_COLORS`, `PALETTE`.
- Type classes: `ev-t-hero display title heading label body body-sm mono num micro`; colour `ev-t-tone hi dim mute bright`.
- Layout classes: `ev-row ev-col ev-gap-0…6 ev-grow ev-between ev-center ev-start ev-end ev-wrap ev-rule ev-vrule`.
- Chamfered custom boxes: class `ev-cb`, then set `--cut-tl/tr/br/bl`, `--cb-bg`, `--cb-edge` on the element (see `hud/hud.css` `.ev-hud__slot`).
- **Pointer**: everything is click-through by default. Panels and controls capture input; add `ev-hit` to your own interactive elements, `passthrough` to purely informational panels.
- **Glass**: never put `opacity < 1`, `filter`, `mask` or `clip-path` on an ancestor of a Panel; it disables the blur. Animate entrances with `<Panel reveal={i}>`; for things without glass use `class="ev-reveal" style={{'--i': i}}`.
- **Entrance animations fill `backwards`, never `both`**: a filling animation keeps its layer on the GPU, and at 4K Chrome began dropping panel edges and text.
- Prefix CSS classes with `ev-` + your area. The reset has zero specificity, so a single class always wins.

## Components (props are documented in each file)
```tsx
<ScreenShell title="Tech" kicker="Vigil OS // Research" onBack={() => cmd.goto('title')} aside={…} actions={…} width={76}>…</ScreenShell>
<Panel title="Cores" kicker="Hearth" icon={<Icon name="ember"/>} actions={…} footer={…} tone="amber" variant="glass|thin|solid|inset|bare"
       cut="md" corners="diag|all|top|…" pad="none|sm|md|lg" glow scan grid reveal={0} revealFrom="up|down|left|right" />
<Button variant="primary|secondary|ghost|danger" size="sm|md|lg" keycap="Enter" icon busy active block disabled tooltip="…">Launch</Button>
<IconButton icon={<Icon name="pause"/>} label="Pause" keycap="Space" badge={3} active />      // label doubles as tooltip
<Tooltip placement="top" content={<TooltipCard title="Rail" kicker="Line pierce" keycap="5" aside="320">…</TooltipCard>}>…</Tooltip>
<Meter value={0.7} secondary={0.4} segments={8} label valueText ghost striped indeterminate pulse ticks />   // ProgressBar = same
<RadialMeter value={1 - cd / total} pie size={3.25}>…</RadialMeter>
<Toggle checked onChange showState/>  <Slider value min max step format ticks onChange onCommit/>
<Select value options={[{value,label,hint,icon}]} onChange/>  <SegmentedControl value options onChange block size/>
<Tabs tabs={[{id,label,icon,badge}]} active onChange keys={['Q','E']}/>      // bind the keys with useHotkey + cycleTab(tabs, active, ±1)
<TextInput value onInput onSubmit rows={3} icon trailing/>  <Field label hint stack>control</Field>
<Modal open onClose title footer width={34} scrim="blur|dim|none">…</Modal>
toast('Saved', { level: 'good', title: 'Hearth' })      // global; <AlertStack items={hud.alerts}/> for HUD alerts: click-through, except items accepted by `canPick`, which call `onPick`
<NumberTicker value flash from={0} format/>  <StatRow label value next icon unit dense/>  <Badge tone dot pulse variant/>
<ScrollArea stickBottom>…</ScrollArea>       // needs a bounded height (flex child or explicit)
<SectionTitle kicker aside/>  <Divider label/>  <TypeText text cps/>  <ThinkingDots/>  <Spinner/>  <Keycap k="shift+R"/>  <KeyHint k label/>
<Portrait who="vesta|rook|atlas|cantor|system|warden" level={state.voiceLevel} speaking={hud.speaking === 'vesta'} size={5} label/>
<ComboBox value options={[{value,label,hint}]} onChange strict busy/>   // type to filter; without `strict` anything may be typed. `<SecretInput>` = dots, for a key: its text is in no prop
```
Icons: `<TowerIcon kind/> <EnemyIcon kind/> <AbilityIcon kind/> <DamageIcon type/> <TargetingIcon mode/> <MedalIcon medal/> <SpeakerIcon who/> <SpeedIcon speed/> <Icon name/>`.
`size` is in rem (default 1em); colour is `currentColor`. All names: gallery → Icons.

## The AI services desk
`bridge.services` (`ServicesDesk` in `src/core/ui.ts`) is the one part of the bridge that answers with promises: the server's services client plus the voice chain, the
microphone and the browser's own speech. It is missing on some development pages. **Keys** go into its calls and nowhere else: never into `UiState`, a store or the console.

## Conventions
```tsx
export function FluxReadout() {
  const { state, commands: cmd } = useBridge();
  const flux = state.hud.value.flux;               // reading .value in render subscribes this component
  useHotkey('n', cmd.callNextWave);                // 'shift+r', ['q','ArrowLeft']; return false to not consume
  return <Button onClick={cmd.callNextWave}>…</Button>;
}
```
- `state.hud` is replaced as a whole on every update. To avoid re-rendering a subtree, derive with `useComputed(() => state.hud.value.wave)`.
- `state.voiceLevel` changes every frame: pass the **signal** to Portrait, never read `.value` in render.
- **Sound**: Button, IconButton, Toggle… already call `commands.uiSound`. For raw `<button>`s call `cmd.uiSound('click' | 'confirm' | 'back' | 'error' | 'hover')`; silence a Button with `sound={false}`.
- **Hotkeys**: `keycap` is display only, bind with `useHotkey`. Keys do not fire while typing or while a Modal above is open (`allowInInput`, `global` override). Modal and ScreenShell bind Esc themselves.
- **Back**: screens reachable from a running mission (settings) use `cmd.goto(backTarget())`, which returns to `mission` or `title`.
- During the cross-fade the outgoing screen stays mounted for about 0.4 s: tolerate null data (`briefing`, `debrief`).

## Colour and second cues
Colour never carries a meaning alone. `Settings.colorblind` swaps the palette (`theme/colorblind.css` + `PALETTE_CVD` / `CORE_CVD` for the UI,
`src/view/shared/palette.ts` for the battlefield; `App` toggles `ev-cvd` on `<html>`, the view reads `ctx.settings` every frame): danger orange,
success white, warnings yellow, Warden blue, the Chorus dark violet, with a lightness step between any two that is pinned by
`theme/colorblind.test.ts`. The shapes below are there in both modes. Give a new state a shape, icon, word or position too,
use tones instead of literal colours, and check it through a deuteranopia filter (`docs/media/colourblind-sheet.jpg`).

| State | Cue besides colour |
|---|---|
| Site accepted / refused / would seal the route | brackets / brackets with a cross and a plate with the reason in words |
| Range: plain / raised / cut | plain ring / teeth pointing out / teeth pointing in; dead zone hatched |
| Enemy health | length of the fill; a notch marks the last quarter |
| Elite / boss | gem on the bar and a turning ring on the ground / wide bar with phase notches |
| Shielded | own row on top of the bar; the Warder's dome is a hex lattice |
| Slowed / stunned / being healed | glyph at the end of the bar: chevrons down / bolt / plus (the most important one of the three) |
| Core at the Hearth / carried / adrift / floating home / lost | field: in its slot / claw plate with a pointer / ring in a dashed hexagon / chevrons up in a dashed hexagon / cross at the exit for 3 s. HUD pip: disc / claw / dashed ring (adrift and floating) / crack, plus "n taken", "n loose" |
| Alert info / warning / danger / good | icon: diamond with an i, triangle, octagon (and a pulse), tick |
| Who speaks | portrait and name; taunts in italics, "Intel" tag |
| Preview: ground / flyer / boss / elite | nothing / plane / Chorus star and white frame / crown |
| Intel certainty | the words "Reading", "Probably", "Faint echo of" |
| Flux short | card goes dark and flat with a bar that fills up to the price; the upgrade button is disabled with "Need n more flux" |
| Tower jammed / hexed / overclocked | plate: struck out / filled, a triangle on its tip with a dot / chevrons up; words in the tower panel |
| Tower building / upgrading | hologram of the next mark and a progress ring; words in the tower panel |
| Medals | one diamond, two diamonds, a star; the name in the debrief |
| Difficulty | always written out |
| Tech owned / available / too dear / locked | tick and "Researched", filled / price / price and "n short" / lock |
| Mission done / open / locked | filled / outlined with a ping / lock |
| Service online / offline | full pulsing lamp / hollow lamp, and the word |

## Status
Finished and checked in the real app (`/?save=0&nointro=1&…`, see src/game/app/README.md) at 1080p and 4K.
`App` also announces a finished or failed expansion with a toast, on any menu screen.
Tests: `npx vitest run src/ui`.
