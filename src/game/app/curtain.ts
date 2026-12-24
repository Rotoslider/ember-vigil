/** Plain DOM layers the app owns: a black curtain between canvas and UI, and a last-resort notice above everything. */

export interface Curtain {
  /** Resolves when the canvas is fully covered. */
  close(ms?: number): Promise<void>;
  open(ms?: number): void;
}

/** `ui` is the UI root; the curtain goes right below it. Starts closed. */
export function createCurtain(ui: HTMLElement): Curtain {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;inset:0;background:#030509;pointer-events:none;opacity:1;transition:opacity 0ms ease';
  ui.before(el);
  let closed = true;
  const fade = (to: 0 | 1, ms: number): void => {
    closed = to === 1;
    el.style.transitionDuration = `${ms}ms`;
    el.style.opacity = String(to);
  };
  return {
    async close(ms = 350) {
      if (closed) return;
      fade(1, ms);
      await new Promise((r) => setTimeout(r, ms));
    },
    open(ms = 900) { fade(0, ms); },
  };
}

/** Full-screen message with a reload button, for what the game cannot recover from by itself. Independent of the UI module. */
export function showNotice(title: string, text: string): () => void {
  document.getElementById('app-notice')?.remove();
  const el = document.createElement('div');
  el.id = 'app-notice';
  el.setAttribute('role', 'alertdialog');
  el.style.cssText = 'position:fixed;inset:0;z-index:1000;display:grid;place-items:center;background:rgba(3,5,9,.92);color:#dfe8f2;font:400 18px/1.5 "Barlow",system-ui,sans-serif;text-align:center';
  const box = document.createElement('div');
  box.style.cssText = 'max-width:34em;padding:2em';
  const h = document.createElement('h1');
  h.textContent = title;
  h.style.cssText = 'margin:0 0 .5em;font:600 30px/1.2 "Chakra Petch","Barlow",system-ui,sans-serif;color:#ffb35c';
  const p = document.createElement('p');
  p.textContent = text;
  p.style.cssText = 'margin:0 0 1.5em';
  const b = document.createElement('button');
  b.textContent = 'Reload';
  b.style.cssText = 'padding:.7em 2em;border:0;background:#ff9a35;color:#1c0b00;font:600 18px/1 "Chakra Petch",system-ui,sans-serif;cursor:pointer';
  b.onclick = () => location.reload();
  box.append(h, p, b);
  el.append(box);
  document.body.append(el);
  b.focus();
  return () => el.remove();
}
