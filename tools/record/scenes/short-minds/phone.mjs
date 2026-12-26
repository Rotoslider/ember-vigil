/**
 * The game's own interface laid out for a phone: the same panels, larger, one under the other. Nothing is drawn that the game does not
 * draw; the parts that are not read in this short (resources, tower cards, speed buttons) are left off.
 */
export const HUD = `
:root { --u: calc(100vw / 27.4 / 16) !important; --safe: 0rem !important; font-size: calc(100vw / 27.4) !important; }
.ev-hud__tc, .ev-hud__tr, .ev-h-build { display: none !important; }
.ev-hud__top, .ev-hud__bottom { display: block !important; position: absolute !important; left: 0; right: 0; margin: 0 !important; padding: 0 !important; }
/* A video app lays its title over the lowest quarter of the picture and its buttons down the right edge: the words stay above and left of them. */
.ev-hud__top { top: 2.7vh !important; bottom: auto !important; }
.ev-hud__tl { zoom: 1.21; margin-left: calc((100vw / 1.21 - 21rem) / 2) !important; }
.ev-h-wave, .ev-h-next__foot { display: none !important; }
.ev-h-next__intent { font-size: 0.9rem !important; }
.ev-h-next__units + .ev-h-next__intent { display: none !important; }
.ev-hud__bottom { top: 41vh !important; bottom: auto !important; }
.ev-h-comms { width: 23.2rem !important; height: 17rem !important; margin: 0 0 0 1rem !important; }
.ev-h-comms .ev-portrait { zoom: 0.8; }
.ev-h-comms__speech { min-height: 6.9rem !important; }
.ev-h-comms__line { font-size: 1.12rem !important; }
.ev-h-ask { order: -1; zoom: 1.4; padding: 0.7rem 0.9rem 0.6rem 0.75rem !important; }
.ev-h-ask .ev-keycap { display: none !important; }
`;
export const MENU = `
:root { --u: calc(100vw / 27 / 16) !important; font-size: calc(100vw / 27) !important; }
.ev-shell { padding: 4.4vh 4.5vw 0 !important; }
.ev-shell__title { font-size: 1.55rem !important; white-space: nowrap; }
.ev-shell__head { min-height: 0 !important; }
.ev-shell__main { flex: none !important; position: absolute !important; top: calc(372 / 1920 * 100vh); left: 4.5vw; right: 11.5vw; width: auto !important; }
.ev-svc { grid-template-columns: minmax(0, 1fr) !important; grid-template-rows: 13.2rem 13.7rem; flex: none !important; }
.ev-svc__cols { grid-template-columns: minmax(0, 1fr) !important; padding: 1rem !important; }
.ev-shell__foot, .ev-svc__rail, .ev-svc__usage, .ev-svc__intro, .ev-svc__cols .ev-svc__col:nth-child(2) { display: none !important; }
.ev-svc__set .ev-panel__foot, .ev-svc__col > .ev-svc__note, .ev-svc__try, .ev-svc__col:has(.ev-field) > p.ev-t-body, .ev-field:has(input[aria-label="Address"]) .ev-field__hint, .ev-field:has(input[aria-label="Address"]) + .ev-field:has(input[aria-label="API key"]), .ev-svc__quick, .ev-svc__page, .ev-svc__col > .ev-t-body-sm { display: none !important; }
`;
/** For options.initScripts: a style sheet in every page of the game (not in the recorder's page around it). */
export const styled = (css) => `(() => { if (window.top === window) return; const add = () => { const s = document.createElement('style'); s.textContent = ${JSON.stringify(css)}; document.documentElement.append(s); }; if (document.documentElement) add(); else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); add(); } }).observe(document, { childList: true }); })();`;
