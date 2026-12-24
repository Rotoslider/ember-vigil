/**
 * Painted stand-in for the 3D battlefield (dev page only): an isometric platform of lit plates with
 * lanes, towers and an ember hearth, so glass, contrast and legibility can be judged without WebGL.
 */
export function paintBackdrop(host: HTMLElement): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh';
  host.appendChild(canvas);
  const draw = (): void => {
    const w = (canvas.width = innerWidth);
    const h = (canvas.height = innerHeight);
    const g = canvas.getContext('2d');
    if (g) paint(g, w, h);
  };
  draw();
  addEventListener('resize', draw);
  return canvas;
}

function paint(g: CanvasRenderingContext2D, w: number, h: number): void {
  let seed = 7;
  const rnd = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const u = h / 1080;
  const sky = g.createLinearGradient(0, 0, w * 0.4, h);
  sky.addColorStop(0, '#4d7a6c');
  sky.addColorStop(0.45, '#2c4d43');
  sky.addColorStop(1, '#14261f');
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  const glow = (x: number, y: number, r: number, c: string): void => {
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, c);
    grd.addColorStop(1, 'transparent');
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  // jungle canopy
  for (let i = 0; i < 1500; i++) {
    const x = rnd() * w;
    const y = rnd() * h;
    const r = (14 + rnd() * 46) * u;
    g.fillStyle = `hsla(${120 + rnd() * 40}, ${24 + rnd() * 26}%, ${10 + rnd() * 20}%, 0.5)`;
    g.beginPath();
    g.ellipse(x, y, r, r * 0.6, rnd() * 3, 0, 7);
    g.fill();
  }
  const N = 22;
  const tw = 40 * u;
  const th = 21 * u;
  const at = (c: number, r: number, z = 0): [number, number] => [w / 2 + (c - r) * tw, h * 0.5 + (c + r - N) * th - z * u];
  const quad = (pts: [number, number][], fill: string): void => {
    g.fillStyle = fill;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  };
  const block = (c: number, r: number, s: number, z0: number, z1: number, hue: number, sat: number, li: number): void => {
    const a = (1 - s) / 2;
    const b = 1 - a;
    quad([at(c + a, r + b, z1), at(c + b, r + b, z1), at(c + b, r + b, z0), at(c + a, r + b, z0)], `hsl(${hue} ${sat}% ${li * 0.55}%)`);
    quad([at(c + b, r + a, z1), at(c + b, r + b, z1), at(c + b, r + b, z0), at(c + b, r + a, z0)], `hsl(${hue} ${sat}% ${li * 0.34}%)`);
    quad([at(c + a, r + a, z1), at(c + b, r + a, z1), at(c + b, r + b, z1), at(c + a, r + b, z1)], `hsl(${hue} ${sat}% ${li}%)`);
  };
  const lane = (c: number, r: number): boolean => r === 6 || (c === 14 && r > 5 && r < 17) || (r === 16 && c > 3 && c < 15) || (c === 4 && r > 15);
  for (let c = 0; c < N; c++) {
    for (let r = 0; r < N; r++) {
      if (lane(c, r)) {
        block(c, r, 1, -40, 0, 200, 14, 17 + rnd() * 3);
        const [x, y] = at(c + 0.5, r + 0.5);
        g.fillStyle = 'rgba(82,220,255,0.55)';
        g.fillRect(x - 5 * u, y - u, 10 * u, 2 * u);
      } else {
        block(c, r, 0.97, -40, 12, 208, 11, 33 + rnd() * 9);
        if (rnd() < 0.13) {
          const col = [190, 32, 285, 8][Math.floor(rnd() * 4)];
          block(c, r, 0.7, 12, 30, 212, 12, 46);
          block(c, r, 0.42, 30, 62, 212, 10, 58);
          const [x, y] = at(c + 0.5, r + 0.5, 64);
          glow(x, y, 46 * u, `hsla(${col}, 100%, 62%, 0.55)`);
          g.fillStyle = `hsl(${col} 100% 82%)`;
          g.fillRect(x - 3 * u, y - 3 * u, 6 * u, 6 * u);
        }
      }
    }
  }
  const [hx, hy] = at(14.5, 11.5, 30);
  glow(hx, hy, 280 * u, 'rgba(255,130,40,0.5)');
  glow(hx, hy, 80 * u, 'rgba(255,236,190,0.95)');
  glow(w * 0.18, h * 0.05, 700 * u, 'rgba(255,224,170,0.25)');
}
