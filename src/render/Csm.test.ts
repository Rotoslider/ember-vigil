import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CascadedShadows } from './Csm';

describe('cascaded shadows', () => {
  it('never resizes a shadow map in place when the quality changes: idle cascades would keep a broken framebuffer', () => {
    const csm = new CascadedShadows(new THREE.Scene());
    const gone = vi.fn();
    for (const l of csm.lights) {
      const map = new THREE.WebGLRenderTarget(2048, 2048);
      map.depthTexture = new THREE.DepthTexture(2048, 2048);
      map.addEventListener('dispose', gone);
      map.depthTexture.addEventListener('dispose', gone);
      l.shadow.map = map;
    }
    csm.configure(4, 2048, 10, 18, 1.7); // same size: nothing to do
    expect(gone).not.toHaveBeenCalled();
    expect(csm.lights.every((l) => l.shadow.map)).toBe(true);
    csm.configure(2, 1024, 6, 10, 1.7);
    expect(gone).toHaveBeenCalledTimes(csm.lights.length * 2);
    expect(csm.lights.map((l) => l.shadow.map)).toEqual([null, null, null, null]);
    expect(csm.lights.every((l) => l.shadow.mapSize.x === 1024)).toBe(true);
  });
});
