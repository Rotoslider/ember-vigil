import { describe, expect, it } from 'vitest';
import type { GraphicsKind } from '../core/types';
import { describeDevice, deviceText } from './device';

type Row = [text: string, name: string, api: string, kind: GraphicsKind];

/**
 * Lines as browsers give them. The first two of "Chrome on Linux" were read from headless Chrome 159 on the development computer; the
 * others are written the way ANGLE, Mesa and the drivers build them (vendor, device name, device number, interface) for devices whose
 * names are known. The numbers in brackets identify the device; the game does not use them.
 */
const CHROME_WINDOWS: Row[] = [
  // the report this was built for: a computer with both, and the browser on the wrong one
  ['ANGLE (Intel, Intel(R) UHD Graphics 770 (0x0000A780) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel UHD Graphics 770', 'Direct3D 11', 'integrated'],
  ['ANGLE (NVIDIA, NVIDIA RTX 4000 Ada Generation (0x000027B2) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA RTX 4000 Ada Generation', 'Direct3D 11', 'separate'],
  // built into the processor
  ['ANGLE (Intel, Intel(R) HD Graphics 520 (0x00001916) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel HD Graphics 520', 'Direct3D 11', 'integrated'],
  ['ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00003EA0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel UHD Graphics 620', 'Direct3D 11', 'integrated'],
  ['ANGLE (Intel, Intel(R) UHD Graphics (0x00009BA4) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel UHD Graphics', 'Direct3D 11', 'integrated'],
  ['ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel Iris Xe Graphics', 'Direct3D 11', 'integrated'],
  ['ANGLE (Intel, Intel(R) Iris(R) Plus Graphics 655 (0x00003EA5) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel Iris Plus Graphics 655', 'Direct3D 11', 'integrated'],
  ['ANGLE (Intel, Intel(R) Arc(TM) Graphics (0x00007D55) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel Arc Graphics', 'Direct3D 11', 'integrated'],
  ['ANGLE (Intel, Intel(R) Arc(TM) 140V GPU (16GB) (0x000064A0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel Arc 140V GPU', 'Direct3D 11', 'integrated'],
  ['ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon Graphics', 'Direct3D 11', 'integrated'],
  ['ANGLE (AMD, AMD Radeon(TM) Vega 8 Graphics (0x000015D8) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon Vega 8 Graphics', 'Direct3D 11', 'integrated'],
  ['ANGLE (AMD, AMD Radeon(TM) RX Vega 11 Graphics (0x000015DD) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon RX Vega 11 Graphics', 'Direct3D 11', 'integrated'],
  ['ANGLE (AMD, AMD Radeon(TM) 680M (0x00001681) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon 680M', 'Direct3D 11', 'integrated'],
  ['ANGLE (AMD, AMD Radeon 780M Graphics (0x000015BF) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon 780M Graphics', 'Direct3D 11', 'integrated'],
  ['ANGLE (AMD, AMD Radeon(TM) 890M Graphics (0x0000150E) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon 890M Graphics', 'Direct3D 11', 'integrated'],
  ['ANGLE (AMD, AMD Radeon(TM) R7 Graphics (0x0000130F) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon R7 Graphics', 'Direct3D 11', 'integrated'],
  // a card of its own
  ['ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA GeForce RTX 3060', 'Direct3D 11', 'separate'],
  ['ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F99) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA GeForce GTX 1650', 'Direct3D 11', 'separate'],
  ['ANGLE (NVIDIA, NVIDIA Quadro P2000 (0x00001C30) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA Quadro P2000', 'Direct3D 11', 'separate'],
  ['ANGLE (AMD, AMD Radeon RX 6600 XT (0x000073FF) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon RX 6600 XT', 'Direct3D 11', 'separate'],
  ['ANGLE (AMD, Radeon RX 580 Series (0x000067DF) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Radeon RX 580 Series', 'Direct3D 11', 'separate'],
  ['ANGLE (AMD, AMD Radeon RX 6800M (0x000073DF) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon RX 6800M', 'Direct3D 11', 'separate'],
  ['ANGLE (AMD, AMD Radeon PRO W7600 (0x00007480) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon PRO W7600', 'Direct3D 11', 'separate'],
  ['ANGLE (AMD, Radeon RX Vega (0x0000687F) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Radeon RX Vega', 'Direct3D 11', 'separate'],
  ['ANGLE (Intel, Intel(R) Arc(TM) A770 Graphics (0x000056A0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel Arc A770 Graphics', 'Direct3D 11', 'separate'],
  ['ANGLE (Intel, Intel(R) Arc(TM) B580 Graphics (0x0000E20B) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel Arc B580 Graphics', 'Direct3D 11', 'separate'],
  ['ANGLE (Intel, Intel(R) Arc(TM) Pro A60M Graphics (0x000056B2) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel Arc Pro A60M Graphics', 'Direct3D 11', 'separate'],
  // no graphics card at work
  ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'SwiftShader (software)', 'Vulkan', 'software'],
  ['ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Microsoft Basic Render Driver (software)', 'Direct3D 11', 'software'],
  ['Google SwiftShader', 'SwiftShader (software)', '', 'software'],
  // the name does not settle it
  ['ANGLE (AMD, AMD Radeon(TM) R9 390 Series (0x000067B1) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon R9 390 Series', 'Direct3D 11', 'unknown'],
  ['ANGLE (AMD, AMD Radeon HD 7700 Series (0x0000683D) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon HD 7700 Series', 'Direct3D 11', 'unknown'],
  ['ANGLE (Intel, Intel(R) Iris(R) Xe MAX Graphics (0x00004905) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel Iris Xe MAX Graphics', 'Direct3D 11', 'unknown'],
  ['ANGLE (Intel, Intel(R) Arc(TM) Something New (0x00001234) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Intel Arc Something New', 'Direct3D 11', 'unknown'],
  ['ANGLE (Parallels, Parallels Display Adapter (WDDM) (0x00004005) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'Parallels Display Adapter', 'Direct3D 11', 'unknown'],
  // older versions of Chrome: the driver's version at the end, or no vendor at all
  ['ANGLE (NVIDIA, NVIDIA GeForce GTX 1060 6GB Direct3D11 vs_5_0 ps_5_0, D3D11-27.21.14.5671)', 'NVIDIA GeForce GTX 1060 6GB', 'Direct3D 11', 'separate'],
  ['ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001636) Direct3D11 vs_5_0 ps_5_0, D3D11-27.20.1020.2002)', 'AMD Radeon Graphics', 'Direct3D 11', 'integrated'],
  ['ANGLE (Intel(R) HD Graphics 4000 Direct3D11 vs_5_0 ps_5_0)', 'Intel HD Graphics 4000', 'Direct3D 11', 'integrated'],
  ['ANGLE (Intel(R) HD Graphics Family Direct3D9Ex vs_3_0 ps_3_0)', 'Intel HD Graphics Family', 'Direct3D 9', 'integrated'],
];

const CHROME_LINUX: Row[] = [
  ['ANGLE (NVIDIA Corporation, NVIDIA RTX PRO 6000 Blackwell Max-Q Workstation Edition/PCIe/SSE2, OpenGL 4.5.0)', 'NVIDIA RTX PRO 6000 Blackwell Max-Q Workstation Edition', 'OpenGL', 'separate'],
  ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'SwiftShader (software)', 'Vulkan', 'software'],
  ['ANGLE (NVIDIA Corporation, NVIDIA GeForce RTX 3080/PCIe/SSE2, OpenGL 4.5.0 NVIDIA 535.154.05)', 'NVIDIA GeForce RTX 3080', 'OpenGL', 'separate'],
  ['ANGLE (Intel, Mesa Intel(R) UHD Graphics 620 (KBL GT2), OpenGL 4.6 (Core Profile) Mesa 23.0.4-0ubuntu1~22.04.1)', 'Intel UHD Graphics 620', 'OpenGL', 'integrated'],
  ['ANGLE (Intel, Mesa Intel(R) Xe Graphics (TGL GT2), OpenGL 4.6 (Core Profile) Mesa 22.2.5)', 'Intel Xe Graphics', 'OpenGL', 'integrated'],
  ['ANGLE (Intel, Mesa Intel(R) Graphics (RPL-P), OpenGL 4.6 (Core Profile) Mesa 23.2.1)', 'Intel Graphics', 'OpenGL', 'integrated'],
  ['ANGLE (Intel Open Source Technology Center, Mesa DRI Intel(R) HD Graphics 620 (KBL GT2), OpenGL 4.6 (Core Profile) Mesa 20.0.8)', 'Intel HD Graphics 620', 'OpenGL', 'integrated'],
  ['ANGLE (Intel, Mesa Intel(R) Arc(tm) Graphics (MTL), OpenGL 4.6 (Core Profile) Mesa 24.0.5)', 'Intel Arc Graphics', 'OpenGL', 'integrated'],
  ['ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL 4.6 (Core Profile) Mesa 23.2.1)', 'Intel Arc A750 Graphics', 'OpenGL', 'separate'],
  ['ANGLE (AMD, AMD Radeon RX 6600 XT (radeonsi, navi23, LLVM 15.0.7, DRM 3.54, 6.5.0-17-generic), OpenGL 4.6 (Core Profile) Mesa 23.2.1)', 'AMD Radeon RX 6600 XT', 'OpenGL', 'separate'],
  ['ANGLE (AMD, AMD Radeon Graphics (radeonsi, renoir, LLVM 15.0.7, DRM 3.49, 6.2.0-39-generic), OpenGL 4.6 (Core Profile) Mesa 23.0.4)', 'AMD Radeon Graphics', 'OpenGL', 'integrated'],
  ['ANGLE (AMD, AMD Radeon Graphics (radeonsi, raphael_mendocino, LLVM 17.0.6, DRM 3.57, 6.8.0-45-generic), OpenGL 4.6 (Core Profile) Mesa 24.0.9)', 'AMD Radeon Graphics', 'OpenGL', 'integrated'],
  // a card too new for Mesa's list of names is "AMD Radeon Graphics" as well: only the code name differs
  ['ANGLE (AMD, AMD Radeon Graphics (radeonsi, navi33, LLVM 15.0.7, DRM 3.54, 6.5.0-17-generic), OpenGL 4.6 (Core Profile) Mesa 23.2.1)', 'AMD Radeon Graphics', 'OpenGL', 'unknown'],
  ['ANGLE (X.Org, AMD RENOIR (DRM 3.40.0, 5.11.0-27-generic, LLVM 12.0.0), OpenGL 4.6 (Core Profile) Mesa 21.0.3)', 'AMD RENOIR', 'OpenGL', 'integrated'],
  ['ANGLE (Mesa, llvmpipe (LLVM 15.0.7, 256 bits), OpenGL 4.5 (Core Profile) Mesa 23.0.4-0ubuntu1~22.04.1)', 'llvmpipe (software)', 'OpenGL', 'software'],
  ['ANGLE (Mesa/X.org, softpipe, OpenGL 3.3 (Core Profile) Mesa 21.2.6)', 'softpipe (software)', 'OpenGL', 'software'],
  ['ANGLE (nouveau, NV137, OpenGL 4.3 (Core Profile) Mesa 23.2.1)', 'NV137', 'OpenGL', 'separate'],
  // with Chrome drawing through Vulkan: the vendor twice, the device number inside
  ['ANGLE (NVIDIA, Vulkan 1.3.277 (NVIDIA NVIDIA GeForce RTX 3070 (0x00002484)), NVIDIA-550.54.14.0)', 'NVIDIA GeForce RTX 3070', 'Vulkan', 'separate'],
  ['ANGLE (Intel, Vulkan 1.3.274 (Intel(R) UHD Graphics 630 (CFL GT2) (0x00003E9B)), Intel open-source Mesa driver-24.0.5)', 'Intel UHD Graphics 630', 'Vulkan', 'integrated'],
  ['ANGLE (AMD, Vulkan 1.3.274 (AMD Radeon RX 6600 XT (RADV NAVI23) (0x000073FF)), RADV-24.0.5)', 'AMD Radeon RX 6600 XT', 'Vulkan', 'separate'],
  ['ANGLE (AMD, Vulkan 1.3.274 (AMD Radeon Graphics (RADV RENOIR) (0x00001636)), RADV-24.0.5)', 'AMD Radeon Graphics', 'Vulkan', 'integrated'],
  ['ANGLE (Mesa, Vulkan 1.3.274 (llvmpipe (LLVM 17.0.6, 256 bits) (0x00000000)), llvmpipe-24.0.5)', 'llvmpipe (software)', 'Vulkan', 'software'],
];

const MAC: Row[] = [
  // Apple chips are neither kind: one chip, and no faster one to switch to
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M1 Pro, Unspecified Version)', 'Apple M1 Pro', 'Metal', 'unknown'],
  ['ANGLE (Apple, ANGLE Metal Renderer: Apple M4, Version 15.3 (Build 24D60))', 'Apple M4', 'Metal', 'unknown'],
  ['ANGLE (Apple, Apple M2, OpenGL 4.1 Metal - 83.1)', 'Apple M2', 'OpenGL', 'unknown'],
  ['ANGLE (Intel Inc., ANGLE Metal Renderer: Intel(R) UHD Graphics 630, Unspecified Version)', 'Intel UHD Graphics 630', 'Metal', 'integrated'],
  ['ANGLE (Intel Inc., Intel(R) Iris(TM) Plus Graphics 655, OpenGL 4.1 INTEL-18.8.6)', 'Intel Iris Plus Graphics 655', 'OpenGL', 'integrated'],
  ['ANGLE (AMD, ANGLE Metal Renderer: AMD Radeon Pro 5500M, Unspecified Version)', 'AMD Radeon Pro 5500M', 'Metal', 'separate'],
  ['ANGLE (ATI Technologies Inc., AMD Radeon Pro 560X OpenGL Engine, OpenGL 4.1 ATI-4.6.20)', 'AMD Radeon Pro 560X', 'OpenGL', 'separate'],
  ['ANGLE (ATI Technologies Inc., AMD Radeon Pro Vega 20 OpenGL Engine, OpenGL 4.1 ATI-4.6.20)', 'AMD Radeon Pro Vega 20', 'OpenGL', 'separate'],
  ['Apple GPU', 'Apple GPU', '', 'unknown'], // Safari
];

/**
 * Firefox rounds the device to one of a few (dom/canvas/SanitizeRenderer.cpp in its source): the left column is what the page gets for
 * the device named in the comment. A GeForce stays a GeForce and Intel's built-in graphics stay that, so those kinds hold. One Radeon
 * stands for cards and for built-in graphics alike, and "Arc A750" for every Arc: unknown.
 */
const FIREFOX: Row[] = [
  // Windows
  ['ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar', 'NVIDIA GeForce GTX 980 or similar', 'Direct3D 11', 'separate'], // a GeForce RTX 3060
  ['ANGLE (NVIDIA, NVIDIA GeForce 8800 GTX Direct3D11 vs_5_0 ps_5_0), or similar', 'NVIDIA GeForce 8800 GTX or similar', 'Direct3D 11', 'separate'], // an RTX 4000 Ada: no "GeForce" in its name
  ['ANGLE (Intel, Intel(R) HD Graphics 400 Direct3D11 vs_5_0 ps_5_0), or similar', 'Intel HD Graphics 400 or similar', 'Direct3D 11', 'integrated'], // UHD Graphics 770
  ['ANGLE (Intel, Intel(R) HD Graphics Direct3D11 vs_5_0 ps_5_0), or similar', 'Intel HD Graphics or similar', 'Direct3D 11', 'integrated'], // Iris Xe Graphics
  ['ANGLE (Intel, Intel(R) Arc(TM) A750 Graphics Direct3D11 vs_5_0 ps_5_0), or similar', 'Intel Arc A750 Graphics or similar', 'Direct3D 11', 'unknown'], // an A770, or the Arc Graphics in a processor
  ['ANGLE (AMD, Radeon R9 200 Series Direct3D11 vs_5_0 ps_5_0), or similar', 'Radeon R9 200 Series or similar', 'Direct3D 11', 'unknown'], // an RX 6600 XT, or a 780M in a processor
  ['ANGLE (AMD, Radeon HD 3200 Graphics Direct3D11 vs_5_0 ps_5_0), or similar', 'Radeon HD 3200 Graphics or similar', 'Direct3D 11', 'unknown'], // "AMD Radeon(TM) Graphics"
  ['ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0), or similar', 'Microsoft Basic Render Driver (software) or similar', 'Direct3D 11', 'software'],
  // Linux and macOS: no wrapper, and the interface is not told
  ['NVIDIA GeForce GTX 980, or similar', 'NVIDIA GeForce GTX 980 or similar', '', 'separate'],
  ['GeForce GTX 980, or similar', 'GeForce GTX 980 or similar', '', 'separate'],
  ['Intel(R) HD Graphics 400, or similar', 'Intel HD Graphics 400 or similar', '', 'integrated'],
  ['Radeon R9 200 Series, or similar', 'Radeon R9 200 Series or similar', '', 'unknown'],
  ['llvmpipe, or similar', 'llvmpipe (software) or similar', '', 'software'],
  ['Apple M1, or similar', 'Apple M1 or similar', '', 'unknown'],
  // nothing to go by
  ['Generic Renderer', '', '', 'unknown'],
  ['Mozilla', '', '', 'unknown'], // with "resist fingerprinting"
];

describe('the graphics device, named', () => {
  for (const [title, rows] of [['Chrome and Edge on Windows', CHROME_WINDOWS], ['Chrome on Linux', CHROME_LINUX], ['Chrome and Safari on macOS', MAC], ['Firefox', FIREFOX]] as const) {
    it(`reads ${title}`, () => {
      for (const [text, name, api, kind] of rows) expect({ text, ...describeDevice(text) }).toEqual({ text, name, api, kind });
    });
  }

  it('gives no name and no kind where the browser hides the device', () => {
    for (const text of ['WebKit WebGL', '', '   ', null, undefined]) expect(describeDevice(text)).toEqual({ name: '', api: '', kind: 'unknown' });
  });

  it('never calls something it does not recognise built-in or software', () => {
    for (const text of ['ANGLE (ARM, Mali-G78, OpenGL ES 3.2)', 'ANGLE (Qualcomm, Adreno (TM) 740, OpenGL ES 3.2)', 'ANGLE (VMware, SVGA3D; build: RELEASE; LLVM;, OpenGL 4.1)', 'ANGLE (Matrox, Matrox G200eW (0x00000532) Direct3D11 vs_4_1 ps_4_1, D3D11)', 'something else entirely', 'ANGLE (', 'ANGLE ()', '((((', 'ANGLE (a, b, c, d, e)']) {
      expect({ text, kind: describeDevice(text).kind }).toEqual({ text, kind: 'unknown' });
    }
  });

  it('leaves the wrapper, device numbers, shader models and trademark signs out of every name', () => {
    for (const [text] of [...CHROME_WINDOWS, ...CHROME_LINUX, ...MAC, ...FIREFOX]) {
      const { name } = describeDevice(text);
      expect(name).not.toMatch(/ANGLE|0x[0-9a-f]{4}|vs_\d|ps_\d|Direct3D|\(R\)|\(TM\)|\/PCIe|OpenGL|Vulkan|Mesa|\bLLVM\b|,|\s\s|^\s|\s$/i);
      expect(name.length).toBeLessThan(60);
    }
  });
});

describe('where the line comes from', () => {
  const gl = (plain: string, named?: string) => {
    const asked: string[] = [];
    return {
      asked,
      RENDERER: 0x1f01,
      getParameter: (p: number) => (p === 0x1f01 ? plain : p === 0x9246 ? named : null),
      getExtension: (n: string) => { asked.push(n); return named === undefined ? null : { UNMASKED_RENDERER_WEBGL: 0x9246 }; },
    };
  };
  it('asks the extension in Chrome, where gl.RENDERER is a mask', () => {
    const chrome = gl('WebKit WebGL', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)');
    expect(deviceText(chrome)).toContain('RTX 3060');
    expect(chrome.asked).toEqual(['WEBGL_debug_renderer_info']);
  });
  it('takes gl.RENDERER in Firefox and leaves the extension alone, which warns there', () => {
    const firefox = gl('NVIDIA GeForce GTX 980, or similar', 'NVIDIA GeForce GTX 980, or similar');
    expect(deviceText(firefox)).toBe('NVIDIA GeForce GTX 980, or similar');
    expect(firefox.asked).toEqual([]);
  });
  it('falls back to gl.RENDERER without the extension', () => {
    expect(deviceText(gl('WebKit WebGL'))).toBe('WebKit WebGL');
    expect(describeDevice(deviceText(gl('WebKit WebGL'))).kind).toBe('unknown');
  });
});
