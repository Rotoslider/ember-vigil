/**
 * The graphics device, named. WebGL gives one line of text about the chip that draws the picture. This turns it into a short name
 * a person recognises, the drawing interface where the text tells it, and a kind (GraphicsKind in src/core/types.ts).
 * Text handling only, no WebGL: every form it has to read is in device.test.ts.
 *
 * The kind decides whether the game warns that the browser is drawing with the wrong chip, and whether a first start begins on
 * Low. A wrong warning is worse than none, so whatever the name does not settle is `unknown`.
 *
 * Forms of the text:
 *   Chrome, Edge   "ANGLE (vendor, device, version)". The device part carries the interface: "... (0x0000A780) Direct3D11 vs_5_0 ps_5_0"
 *                  on Windows, the OpenGL driver's own name on Linux, "Vulkan 1.3.0 (device (0x...))", "ANGLE Metal Renderer: device".
 *   Firefox        rounds the device to one of a few well-known ones and says so: "ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11
 *                  vs_5_0 ps_5_0), or similar" on Windows, "NVIDIA GeForce GTX 980, or similar" elsewhere. Every Radeon reads as one of
 *                  three Radeons, an RTX 4000 Ada as "GeForce 8800 GTX". The name is shown as given, with "or similar".
 *   Safari         "Apple GPU".
 *
 * Intel under Mesa (Linux): the name is followed by Mesa's code name for the chip in brackets, "Mesa Intel(R) UHD Graphics 620 (KBL GT2)".
 * Mesa calls many devices just "Intel(R) Graphics", cards of the Arc series among them, and names the graphics built into the
 * processors of 2026 "Arc(tm) B390" beside the card "Arc(tm) B580": there the code name decides, not the name.
 */
import type { GraphicsDevice, GraphicsKind } from '../core/types';

/** What gl.RENDERER says where the device is hidden: no name at all. */
const MASKED = /^(webkit webgl|mozilla|generic renderer)?$/i;
/** Firefox's mark on a name that it has rounded. */
const ROUNDED = /\s*,\s*or similar\s*$/i;

const SOFTWARE = /swiftshader|llvmpipe|lavapipe|softpipe|software rasterizer|software renderer|basic render driver|basic display adapter|\bwarp\b/i;
/**
 * Code names by which Mesa knows AMD processors with built-in graphics. Their graphics are called "AMD Radeon Graphics", and so is a
 * new card that Mesa has no name for yet: only the code name tells them apart.
 */
const AMD_BUILT_IN = /\b(kaveri|kabini|mullins|carrizo|stoney|raven2?|picasso|renoir|lucienne|cezanne|barcelo|rembrandt|yellow_carp|raphael|mendocino|raphael_mendocino|vangogh|phoenix2?|hawk_point\d?|strix\d?|strix_halo|krackan\d?)\b/i;
/** The text comes from a Mesa driver (Linux). */
const MESA = /\b(mesa|radeonsi|radv|llvm|drm)\b/i;
/**
 * Mesa's code names for Intel devices (include/pci_ids in its source), as they stand in brackets after the name. Cards of their own:
 * DG2 is the Arc A series, BMG the B series. DG1 and SG1 are the Iris Xe MAX and its kin, ATS-M the cards for data centres.
 */
const INTEL_CARD = /\b(DG2|BMG)\b/;
const INTEL_ODD_CARD = /\b(DG1|SG1|ATS-M)\b/;
/** Processors with graphics built in, Ironlake of 2010 to Nova Lake. "ADL-S GT1", "RPL-P" and "AML-KBL" begin with one of these. */
const INTEL_BUILT_IN = /\b(ILK|SNB|IVB|HSW|BYT|CHV|BSW|BDW|SKL|BXT|APL|KBL|GLK|CFL|WHL|AML|CML|CNL|ICL|EHL|JSL|TGL|RKL|ADL|RPL|MTL|ARL|LNL|PTL|WCL|NVL)\b/;

/** Split at commas that are not inside brackets. */
function parts(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '(') depth++;
    else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ',' && depth === 0) {
      out.push(text.slice(from, i));
      from = i + 1;
    }
  }
  out.push(text.slice(from));
  return out.map((s) => s.trim());
}

/** The device's name without what drivers and browsers hang on it. */
function tidy(device: string): string {
  let s = device
    .replace(/^ANGLE Metal Renderer:\s*/i, '')
    .replace(/\s+OpenGL Engine$/i, '')
    .replace(/\s*Direct3D\s?\d+(?:Ex)?(?:\s+vs_\d+_\d+\s+ps_\d+_\d+)?/i, '') // the interface and its shader models
    .replace(/\/PCIe?\/SSE2|\/SSE2/gi, '')
    .replace(/\((?:R|TM|C)\)|[®™©]/gi, '');
  // What is left in brackets is a device number, a code name or the driver's compiler.
  while (/\([^()]*\)/.test(s)) s = s.replace(/\([^()]*\)/g, ' ');
  s = s.replace(/[()]/g, ' ').replace(/^\s*Mesa(?:\s+DRI)?\s+/i, '').replace(/\b(Corporation|Inc\.?|Technologies)(?=\s|$)/gi, ' ');
  const words = s.split(/\s+/).filter(Boolean);
  // "NVIDIA NVIDIA GeForce RTX 3070": the vendor, and the name that begins with it
  return words.filter((w, i) => i === 0 || w.toLowerCase() !== words[i - 1].toLowerCase()).join(' ');
}

/** What is known about the text besides the device's name. */
interface Reading {
  vendor: string;
  /** The device part as the browser gave it, brackets and all. */
  device: string;
  /** The driver's version, where the browser tells it: under Vulkan this is where Mesa is named. */
  version: string;
  /** Firefox rounded the name. */
  rounded: boolean;
  /** Inside "ANGLE (...)": Chrome and Edge everywhere, Firefox on Windows. */
  wrapped: boolean;
}

function intelKind(name: string, r: Reading): GraphicsKind {
  // Mesa's code name settles it, whatever the name says: "Intel(R) Graphics (BMG G21)" and "Iris(R) Xe Graphics (DG1)" are cards,
  // "Arc(tm) B390 (PTL)" is built into a processor.
  const codes = [...r.device.matchAll(/\(([^()]*)\)/g)].map((m) => m[1]).join(' ');
  if (INTEL_CARD.test(codes)) return 'separate';
  if (INTEL_ODD_CARD.test(codes)) return 'unknown';
  if (INTEL_BUILT_IN.test(codes)) return 'integrated';
  if (/\barc\b/i.test(name)) {
    if (r.rounded) return 'unknown'; // Firefox calls every Arc an A750, the ones built into a processor too
    if (/\b1\d0[VT]\b/.test(name) || /\bArc (?:Pro )?Graphics$/i.test(name)) return 'integrated'; // 140V, 130T; "Arc Graphics" with no model
    if (/\bB3[79]0\b/.test(name)) return 'integrated'; // B390 and B370 are in the processors of 2026 (Panther Lake); B570 and B580 are cards
    if (/\bB3\d0\b/.test(name)) return 'unknown';
    if (/\b[AB]\d{2,3}[ME]?\b/.test(name)) return 'separate'; // A380, A770M, A310E, B580, Pro A60M
    return 'unknown';
  }
  if (/xe max|data ?center|\bflex\b/i.test(name)) return 'unknown';
  if (/^Intel Graphics$/i.test(name) && MESA.test(`${r.device} ${r.version}`)) return 'unknown'; // Mesa's name for cards and chips alike, and no code name that is known
  // Firefox outside Windows: Mesa writes "Arc(tm)", Firefox looks for "Arc(TM)", so an Arc card reads as "Intel(R) HD Graphics" like
  // every chip whose name has no number
  if (r.rounded && !r.wrapped && /^Intel HD Graphics$/i.test(name)) return 'unknown';
  return /graphics|\biris\b|\bu?hd\b|\bxe\b|\bgma\b|945gm/i.test(name) ? 'integrated' : 'unknown';
}

function kindOf(name: string, r: Reading): GraphicsKind {
  const all = `${r.vendor} ${r.device}`;
  if (SOFTWARE.test(all)) return 'software';
  if (/tegra/i.test(all)) return 'unknown';
  if (/nvidia|geforce|quadro|\btitan\b|nouveau/i.test(all)) return 'separate';
  if (/apple/i.test(all)) return 'unknown';
  if (/intel/i.test(all)) return intelKind(name, r);
  if (/\bamd\b|\bati\b|radeon|firepro/i.test(all)) {
    if (r.rounded) return 'unknown'; // one of three Radeons stands for all of them
    const vega = /\bvega\s*(\d+)\b/i.exec(name);
    if (/\bpro\s+vega\b/i.test(name)) return 'separate';
    if (vega) return Number(vega[1]) <= 11 ? 'integrated' : 'separate'; // Vega 3 to 11 are in processors, Vega 56 and 64 are cards
    if (/\bradeon\s+(?:pro|rx|vii)\b|firepro/i.test(name)) return 'separate';
    if (/\b[6-9]\d0M\b|\b80[456]0S\b/.test(name)) return 'integrated'; // 610M to 890M, 8060S
    if (/\bradeon\s+r[2-7]\s+graphics\b/i.test(name)) return 'integrated';
    if (AMD_BUILT_IN.test(r.device)) return 'integrated';
    if (/^(?:AMD\s+)?Radeon\s+Graphics$/i.test(name)) return MESA.test(r.device) ? 'unknown' : 'integrated';
    return 'unknown';
  }
  return 'unknown';
}

/** Read the line WebGL gives about the device: `WEBGL_debug_renderer_info`, or `gl.RENDERER` where that is all there is. */
export function describeDevice(text: string | null | undefined): GraphicsDevice {
  let rest = String(text ?? '').trim();
  if (MASKED.test(rest)) return { name: '', api: '', kind: 'unknown' };
  const rounded = ROUNDED.test(rest);
  rest = rest.replace(ROUNDED, '');

  let vendor = '';
  let device = rest;
  let version = '';
  let api = '';
  const angle = /^ANGLE\s*\((.*)\)(\s+on\s+Vulkan[\d. ]*)?$/is.exec(rest);
  if (angle) {
    const p = parts(angle[1]);
    if (p.length === 1) device = p[0]; // before 2021: "ANGLE (NVIDIA GeForce GTX 1060 6GB Direct3D11 vs_5_0 ps_5_0)"
    else {
      vendor = p[0];
      version = p.length > 2 ? p[p.length - 1] : '';
      device = p.slice(1, p.length > 2 ? -1 : undefined).join(', ');
    }
    if (angle[2]) api = 'Vulkan';
  }
  const d3d = /Direct3D\s?(\d+)/i.exec(device) ?? /^D3D(\d+)/i.exec(version);
  const vulkan = /^Vulkan\s+[\d.]+\s*\((.*)\)$/is.exec(device);
  if (d3d) api = `Direct3D ${d3d[1]}`;
  else if (vulkan) {
    api = 'Vulkan';
    device = vulkan[1];
  } else if (/ANGLE Metal Renderer/i.test(device)) api = 'Metal';
  else if (/^OpenGL/i.test(version) || /OpenGL Engine$/i.test(device)) api = 'OpenGL';

  let name = tidy(device);
  const kind = kindOf(name, { vendor, device, version, rounded, wrapped: angle !== null });
  // software drawing has names nobody knows: the short one, and what it is
  if (kind === 'software') name = (/swiftshader/i.test(name) ? 'SwiftShader' : /llvmpipe|lavapipe|softpipe/i.exec(name)?.[0].toLowerCase()) ?? name;
  if (rounded && name) name += ' or similar';
  if (kind === 'software') name += ' (software)';
  return { name, api, kind };
}

/** The part of a WebGL context that tells about the device. */
export interface DeviceSource {
  readonly RENDERER: number;
  getParameter(name: number): unknown;
  getExtension(name: string): unknown;
}

/**
 * The line to hand to `describeDevice`. Chrome and Safari hide the device in `gl.RENDERER` and name it through the extension. Firefox
 * names it in `gl.RENDERER`, and warns in the console about every use of the extension: so the extension is asked only where it is needed.
 */
export function deviceText(gl: DeviceSource): string {
  const plain = String(gl.getParameter(gl.RENDERER) ?? '');
  if (!MASKED.test(plain.trim())) return plain;
  const ext = gl.getExtension('WEBGL_debug_renderer_info') as { UNMASKED_RENDERER_WEBGL: number } | null;
  const named = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '') : '';
  return named || plain;
}
