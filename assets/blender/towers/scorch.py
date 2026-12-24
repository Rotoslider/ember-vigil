"""Scorch tower, Mk I / II / III  ->  public/models/tower_scorch_mk{1,2,3}.glb

Short-range crowd burner: a squat furnace on a hexagonal blast skirt.  A low armoured hull carries
a trunnion drum between two cheek plates; plasma nozzles with cooling fins, slotted heat shrouds
and a pilot light grow out of the drum.  Twin pressurised fuel bottles stand on a rack at the back
and feed the nozzles through copper lines and rotary couplings in the trunnion hubs; a blower
turbine on the roof feeds the fire.

    Mk I   one nozzle, two bottles, one exhaust stack
    Mk II  two nozzles, bigger bottles, blast hood, two stacks
    Mk III three nozzles, four bottles, side skirts, glowing stacks

    .tools/blender/blender -b --python assets/blender/towers/scorch.py [-- --only mk3]

Node tree
    tower_scorch_mk<n>
    |- base, glow_furnace (skirt louvres + ring), glow_warn (Mk II+)
    `- yaw                turntable, hull, bottles                       pivot (0, 0, 0.66)
       |- spin_fan        roof blower {axis: Z, speed: 14}
       |- glow_fuel       bottle sight glasses, fan throat, stack tips
       |- fx_vent, fx_vent2  exhaust stacks
       `- pitch           trunnion drum, shrouds, pilot, hood            pivot (0, PY, tz)
          |- barrel1..N   nozzle liners (recoil along Y), each with a glow_throat<i> child
          |- glow_heat    hot liners seen through the shroud slots
          |- glow_pilot   pilot flames
          |- muzzle1..N, fx_main, fx_pilot
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _towers_a_kit import *  # noqa: E402,F401,F403

CFG = {
    1: dict(tz=1.23, gap=0.31, cheek=0.25, roof=1.48, nozz=[(0.0, 0.0, 0.135)], tip=1.56, drum=0.27, plate=0.026,
            br=0.25, bl=1.12, bx=0.33, stacks=(0.0,), skirt_h=0.34, hex=1.57),
    2: dict(tz=1.27, gap=0.40, cheek=0.27, roof=1.54, nozz=[(-0.183, 0.0, 0.122), (0.183, 0.0, 0.122)], tip=1.60, drum=0.29, plate=0.031,
            br=0.285, bl=1.24, bx=0.36, stacks=(-0.0,), skirt_h=0.36, hex=1.62),
    3: dict(tz=1.32, gap=0.47, cheek=0.29, roof=1.60, nozz=[(-0.245, -0.06, 0.13), (0.245, -0.06, 0.13), (0.0, 0.165, 0.13)], tip=1.68,
            drum=0.33, plate=0.036, br=0.30, bl=1.32, bx=0.36, stacks=(-0.62, 0.62), skirt_h=0.38, hex=1.69),
}
YAW_Z = 0.66
PY = -0.42              # trunnion axis (y)
RACK_Y = 0.97           # fuel bottle rack
TILT = 9.0              # bottles lean back


# =============================================================================================
# base: hexagonal blast skirt with a furnace glowing between the armour blocks
# =============================================================================================

def build_base(mk, c):
    S = []
    hx = fillet_path(circle_points(c['hex'], 6), 0.16, 2, closed=True)
    S.append(extrude_polygon(hx, 0.075, bevel=0.014, mat='metal_dark'))
    S.append(extrude_polygon(fillet_path(circle_points(c['hex'] - 0.10, 6), 0.14, 2, closed=True), 0.07, bevel=0.012, loc=(0, 0, 0.065),
                             mat='hull_secondary'))
    # furnace core: dark cone, glowing slot under the bearing race, toothed ring
    S.append(lathe([(0.80, 0.12), (1.14, 0.12, 0.012), (1.06, 0.40, 0.012), (0.965, 0.50, 0.01), (0.965, 0.525), (0.93, 0.53), (0.93, 0.572),
                    (0.965, 0.577), (0.965, 0.60), (0.80, 0.60)], 48, cap=False, mat='metal_dark'))
    S.append(tube(0.948, 0.91, 0.034, segs=48, loc=(0, 0, 0.551), mat='emissive_primary'))
    S.append(lathe([(0.80, 0.59), (1.02, 0.59, 0.008), (1.02, 0.622, 0.008), (0.98, 0.627), (0.98, YAW_Z), (0.80, YAW_Z)], 48,
                   fillet_segs=2, cap=False, mat='metal_dark'))
    S.append(gear_ring(0.975, teeth=60, depth=0.03, height=0.032, width=0.03, loc=(0, 0, 0.645), mat='metal_bare'))
    h = c['skirt_h']
    th = c['plate']
    # six sloped armour blocks on the hexagon's flats (built facing +X, turned into place)
    w = 0.96
    for a in (30, 90, 150, 210, 270, 330):
        B = []
        # plan-tapered block so neighbours leave a radial gap for the furnace louvres
        blk = extrude_polygon([(0.98, 0.12), (1.315, 0.12), (1.315, 0.20), (1.10, 0.12 + h), (0.98, 0.12 + h)], w, plane='XZ', mat='hull_secondary')
        cutr = [xform(box((1.2, 0.5, 1.2), loc=(1.15, 0, 0)), rot=(0, 0, s * 25.0), loc=(-0.02, s * 0.655, 0.3)) for s in (-1, 1)]
        cut(blk, cutr)
        n = V((h - 0.08, 0, 0.215)).normalized()
        kind = {270: 'front', 90: 'rear'}.get(a, 'side')

        def sel(cc, nn, ar):
            return nn.x > 0.3 and nn.z > 0.3
        mid = (1.2075, 0, 0.12 + 0.04 + h / 2)

        def holes(cc, nn, tl, kind=kind):
            if kind == 'side':
                u, v = tl(mid)
                return [fillet_path(rect_points(0.05, 0.17, center=(u + k * 0.085, v)), 0.022, 2, closed=True) for k in (-1, 0, 1)]
            return None
        pl = face_plates(blk, inset=0.022, thickness=th, chamfer=0.01, select=sel, holes=holes, cut=0.045)
        bevel_edges(blk, 0.012, 2)
        B += [blk, pl]
        if kind == 'side':
            B.append(armor_plate(rect_points(0.28, 0.2), 0.006, 0, loc=off(mid, n, 0.001), axis=n, mat='carbon'))
        f = off(mid, n, th)
        if kind == 'front':        # front: accent chevron + hazard lip
            for k in range(2 if mk == 1 else 3):
                s_ = 0.15 - 0.045 * k
                B.append(armor_plate([(-s_ - 0.05, 0.03), (0, -0.03), (s_ + 0.05, 0.03), (s_ + 0.05, 0.062), (0, 0.002), (-s_ - 0.05, 0.062)],
                                     0.007, 0.002, segs=1, loc=off(off(f, n, -0.002), (-n.z, 0, n.x), -0.055 + 0.052 * k), axis=n,
                                     mat='hull_accent'))
        if kind == 'rear':         # rear: fill port with twin couplings
            B.append(armor_plate(cut_rect_points(0.40, 0.17, 0.03), 0.012, 0.004, loc=off(f, n, -0.002), axis=n, mat='metal_dark'))
            for sy in (-1, 1):
                B.append(lathe([(0, 0), (0.06, 0, 0.004), (0.06, 0.03, 0.006), (0.042, 0.035), (0.042, 0.075, 0.006), (0, 0.075)], 14, fillet_segs=1,
                               loc=off(off(f, n, 0.008), (0, 1, 0), sy * 0.10), axis=n, mat='copper'))
        for sy in (-1, 1):
            B.append(bolts([off(off(f, (0, 1, 0), sy * 0.33), (-n.z, 0, n.x), sv * 0.115 - 0.01) for sv in (-1, 1)], r=0.013,
                           normal=n))
            # hazard kick-strip on the vertical lip
        B.append(box((0.012, 0.62, 0.05), bevel=0.003, segs=1, loc=(1.318, 0, 0.158), mat='hazard' if kind == 'front' else 'hull_accent'))
        B = join(B)
        xform(B, rot=(0, 0, a))
        S.append(B)
    # hexagon corners: louvred furnace mouths and anchor bolts
    for a in (0, 60, 120, 180, 240, 300):
        L = []
        L.append(box((0.03, 0.145, 0.26), loc=(1.115, 0, 0.27), rot=(0, -12, 0), mat='emissive_primary'))
        for k in range(4):
            L.append(box((0.10, 0.19, 0.022), bevel=0.004, segs=1, loc=(1.155 - 0.012 * k, 0, 0.175 + 0.062 * k), rot=(0, 32, 0),
                         mat='metal_heat'))
        for sy in (-1, 1):
            L.append(extrude_polygon([(1.06, 0.12), (1.25, 0.12), (1.235, 0.22), (1.13, 0.43), (1.06, 0.43)], 0.024, plane='XZ', bevel=0.005, segs=1,
                                     loc=(0, sy * 0.10, 0), mat='metal_dark'))
        L.append(lathe([(0, 0.13), (0.105, 0.13, 0.006), (0.105, 0.165, 0.01), (0.07, 0.185, 0.006), (0.07, 0.20), (0, 0.20)], 14, fillet_segs=1,
                       loc=(c['hex'] - 0.235, 0, 0), mat='hazard'))
        L.append(hex_prism(0.05, 0.05, bevel=0.006, segs=1, loc=(c['hex'] - 0.235, 0, 0.215), mat='metal_bare'))
        if mk >= 2 and a in (0, 60, 120, 180, 240, 300) and a % 120 == 0:
            L.append(warning_light(0.03, 0.05, cage=(mk == 3), loc=(c['hex'] - 0.235, 0.0, 0.238)))
        L = join(L)
        xform(L, rot=(0, 0, a))
        S.append(L)
    return join(S)


# =============================================================================================
# fuel bottle, exhaust stack
# =============================================================================================

def build_bottle(r, L, side, mk, small=False):
    """Pressurised bottle standing on local z = 0; ``side`` (+1 / -1) is where the sight glass points."""
    P = []
    prof = [(0, 0), (r * 0.78, 0, 0.012), (r * 0.78, 0.05), (r * 0.9, 0.06)]
    prof += [(r, 0.06 + r * 0.25), (r, L * 0.20), (r + 0.014, L * 0.20 + 0.008, 0.004), (r + 0.014, L * 0.20 + 0.06, 0.004), (r, L * 0.20 + 0.068),
             (r, L * 0.62), (r + 0.010, L * 0.62 + 0.006, 0.003), (r + 0.010, L * 0.62 + 0.15, 0.003), (r, L * 0.62 + 0.156)]
    zsh = L - r * 0.62
    prof += dome(r, zsh, r * 0.62, 0, 72, 6)
    prof += [(r * 0.30, L), (r * 0.30, L + 0.045, 0.008), (0, L + 0.045)]
    b = lathe(prof, 20 if small else 26, fillet_segs=1, mat='hull_primary')
    assign_faces(b, 'metal_dark', lambda p, n, f: p.z < 0.062 or p.z > L - 0.012)
    assign_faces(b, 'metal_bare', lambda p, n, f: L * 0.2 < p.z < L * 0.2 + 0.068)
    assign_faces(b, 'hull_accent', lambda p, n, f: L * 0.62 < p.z < L * 0.62 + 0.157)
    P.append(b)
    # valve block, hand wheel and guard cage
    P.append(box((r * 0.42, r * 0.42, 0.075), bevel=0.01, segs=1, loc=(0, 0, L + 0.075), mat='metal_bare'))
    if small:
        P.append(cylinder(r * 0.16, 0.06, segs=10, bevel=0.006, bevel_segs=1, loc=(0, 0, L + 0.13), mat='copper'))
    else:
        P.append(handwheel(r * 0.30, loc=(0, 0, L + 0.11)))
        cage = []
        for a in (45, 135, 225, 315):
            cage.append(pipe([pol(r * 0.80, a, L - r * 0.22), pol(r * 0.70, a, L + 0.10), pol(r * 0.52, a, L + 0.185)], 0.011, segs=6, fillet=0.05,
                             fillet_segs=2, mat='metal_dark'))
        cage.append(torus(r * 0.52, 0.013, segs=16, ring_segs=5, loc=(0, 0, L + 0.185), mat='metal_dark'))
        P += cage
    if not small:                                        # rear: data placard, hazard flash, lifting lug
        P.append(arc_plate(r - 0.003, 0.012, 62, 118, L * 0.17, z=L * 0.36, bevel=0.003, segs=5, mat='metal_dark'))
        P.append(arc_plate(r + 0.006, 0.006, 70, 110, L * 0.045, z=L * 0.455, bevel=0, segs=4, mat='hazard'))
        P.append(arc_plate(r + 0.006, 0.006, 70, 98, 0.022, z=L * 0.40, bevel=0, segs=3, mat='hull_primary'))
        P.append(arc_plate(r + 0.006, 0.006, 70, 90, 0.022, z=L * 0.375, bevel=0, segs=3, mat='hull_primary'))
        P.append(bolts([pol(r + 0.004, 90 + s_ * 40, L * 0.775) for s_ in (-1, 1)], r=0.012, normal=(0, 1, 0)))
    # sight glass: glowing level tube between two fittings, looking forward / outward
    a = -90 + side * 42
    zg0, zg1 = L * 0.30, L * 0.585
    p0, p1 = pol(r + 0.012, a, zg0), pol(r + 0.012, a, zg1)
    P.append(armor_plate(rect_points(0.075, zg1 - zg0 + 0.05), 0.012, 0.004, segs=1, loc=pol(r - 0.006, a, (zg0 + zg1) / 2), axis=pol(1, a),
                         mat='metal_dark'))
    P.append(capsule(0.019, zg1 - zg0, segs=10, rings=3, loc=off(pol(r + 0.012, a, (zg0 + zg1) / 2), pol(1, a), 0.002), mat='emissive_primary'))
    for p in (p0, p1):
        P.append(box((0.06, 0.045, 0.03), bevel=0.005, segs=1, loc=p, rot=(0, 0, a + 90), mat='metal_bare'))
    return P


def build_stack(mk, h):
    """Exhaust stack along +Z from z = 0 with a slotted heat guard; (parts, tip height)."""
    P = [lathe([(0, 0), (0.095, 0, 0.008), (0.095, 0.05, 0.008), (0.062, 0.06), (0.062, h - 0.10), (0.082, h - 0.08, 0.006), (0.082, h, 0.004), (0.062, h),
                (0.055, h - 0.12), (0, h - 0.12)], 16, fillet_segs=1, mat='metal_heat')]
    g = tube(0.09, 0.08, h * 0.5, segs=16, mat='metal_dark')
    sl = [rounded_box((0.3, 0.024, h * 0.36), 0.011, segs=2, rot=(90, 0, 0), loc=(0, 0, 0)) for _ in range(1)][0]
    sl = box((0.3, 0.024, h * 0.36))
    cut(g, radial_array(sl, 4, angle=135, join=False), mat='carbon')
    P.append(xform(g, loc=(0, 0, h * 0.42)))
    for z in (h * 0.17, h * 0.67):
        P.append(tube(0.098, 0.06, 0.032, segs=16, loc=(0, 0, z), mat='metal_bare'))
    P.append(tube(0.089, 0.076, 0.05, segs=18, loc=(0, 0, h - 0.045), mat='hull_accent'))
    P.append(cylinder(0.054, 0.012, segs=14, loc=(0, 0, h - 0.10), mat='emissive_primary'))
    return P


# =============================================================================================
# hull (yaw)
# =============================================================================================

def build_hull(mk, c):
    tz, g, cw, roof, th = c['tz'], c['gap'], c['cheek'], c['roof'], c['plate']
    hw = g + cw
    S, info = [], {}
    # ---- turntable
    S.append(lathe([(0.30, YAW_Z), (0.95, YAW_Z), (0.95, 0.715, 0.012), (0.90, 0.745, 0.008), (0.74, 0.745), (0.50, 0.745), (0.30, 0.745)], 48,
                   cap=False, mat='metal_dark'))
    S.append(bolt_circle(0.87, 18, r=0.013, loc=(0, 0, 0.745)))
    z0 = 0.74
    # ---- engine block behind the drum
    yw = PY + c['drum'] + 0.045                          # front wall, clear of the drum
    A = [(yw, z0), (yw, roof - 0.20), (yw + 0.13, roof), (0.60, roof), (0.80, roof - 0.20), (0.80, z0 + 0.17), (0.66, z0)]
    bw = hw - 0.065                                      # engine block half width: the cheeks stand proud of it
    core = extrude_polygon(A, 2 * bw, plane='YZ')
    prof = [(-bw - .1, z0 - .1), (bw + .1, z0 - .1), (bw + .1, roof - 0.17), (bw - 0.11, roof + 0.06), (-bw + 0.11, roof + 0.06), (-bw - .1, roof - 0.17)]
    intersect(core, extrude_polygon(prof, 3, plane='XZ'))
    assign(core, 'hull_secondary')
    fr = 0.235 + 0.02 * mk
    fy = 0.30

    def holes(cc, nn, tl):
        if nn.z > 0.95:
            return [circle(fr + 0.05, tl((0, fy, roof)), 32)]
        if abs(nn.x) > 0.95:                             # cooling slots in the flanks
            u, v = tl((nn.x * bw, 0.42, tz + 0.03))
            return [fillet_path(rect_points(0.045, 0.21, center=(u + k * 0.085, v)), 0.02, 2, closed=True) for k in (-1.5, -0.5, 0.5, 1.5)]
        return None
    pl = face_plates(core, inset=0.026, thickness=th, chamfer=0.011, cut=0.035, holes=holes, min_area=0.012,
                     select=lambda cc, nn, ar: nn.z > -0.3 and nn.y < 0.95 and nn.y > -0.95)
    bevel_edges(core, 0.016, 2)
    S += [core, pl]
    for sx in (-1, 1):
        S.append(box((0.01, 0.40, 0.27), loc=(sx * (bw + 0.002), 0.42, tz + 0.03), mat='carbon'))
        # fender locker along the flank: hinged lid, latch, accent stripe
        if mk == 3:
            continue                                     # Mk III has the armoured skirt there
        lx = bw + th
        lk = tapered_box((0.15, 0.60, 0.19), top=(0.62, 0.95), shift=(-sx * 0.028, 0), bevel=0.012, loc=(sx * (lx + 0.055), 0.40, z0 + 0.105), mat='hull_secondary')
        S.append(lk)
        S.append(armor_plate(cut_rect_points(0.52, 0.12, 0.02), 0.018, 0.006, loc=(sx * (lx + 0.112), 0.40, z0 + 0.105), axis=(sx, 0, 0.15), mat='hull_primary'))
        S.append(armor_plate(rect_points(0.30, 0.022), 0.005, 0.0015, segs=1, loc=(sx * (lx + 0.128), 0.36, z0 + 0.13), axis=(sx, 0, 0.15), mat='hull_accent'))
        S.append(handle((sx * (lx + 0.13), 0.32, z0 + 0.085), (sx * (lx + 0.13), 0.44, z0 + 0.085), standoff=0.03, r=0.007, segs=6, normal=(sx, 0, 0)))
        for y in (0.20, 0.60):
            S.append(box((0.012, 0.03, 0.05), bevel=0.003, segs=1, loc=(sx * (lx + 0.13), y, z0 + 0.10), mat='metal_bare'))
    # ---- blower: dark well, glowing throat ring, shroud, guard; wheel returned separately
    S.append(cylinder(fr + 0.045, 0.02, segs=32, loc=(0, fy, roof + 0.004), mat='carbon'))
    S.append(torus(fr * 0.72, 0.018, segs=28, ring_segs=5, loc=(0, fy, roof + 0.018), mat='emissive_primary'))
    zr = roof + 0.135
    S.append(lathe([(fr + 0.012, roof), (fr + 0.075, roof, 0.004), (fr + 0.075, roof + 0.075, 0.01), (fr + 0.045, zr, 0.012), (fr + 0.012, zr, 0.008)], 36,
                   closed=True, fillet_segs=1, loc=(0, fy, 0), mat='metal_dark'))
    S.append(tube(fr + 0.082, fr + 0.06, 0.028, segs=36, loc=(0, fy, roof + 0.05), mat='hull_accent'))
    S.append(bolt_circle(fr + 0.034, 8, r=0.01, start=22.5, loc=(0, fy, zr - 0.004)))
    for a in (0, 90):
        S.append(box((2 * fr + 0.05, 0.022, 0.014), bevel=0.003, segs=1, loc=(0, fy, zr - 0.012), rot=(0, 0, a + 45), mat='metal_dark'))
    S.append(torus(fr * 0.55, 0.007, segs=24, ring_segs=6, loc=(0, fy, zr - 0.012), mat='metal_dark'))
    S.append(cylinder(0.05, 0.028, segs=14, bevel=0.006, bevel_segs=1, loc=(0, fy, zr - 0.008), mat='hull_accent'))
    wheel = fan(fr, 7 + 2 * mk, h=0.035)
    xform(wheel, loc=(0, fy, roof + 0.068))
    info['fan'] = (wheel, (0, fy, roof + 0.068))
    # ---- cheeks: armoured brackets that carry the trunnion
    yf = PY - 0.42
    for sx in (-1, 1):
        ck = extrude_polygon([(0.0, z0), (yf + 0.22, z0), (yf, z0 + 0.20), (yf + 0.02, tz - 0.02), (PY - 0.12, roof - 0.02), (0.0, roof - 0.02)], cw, plane='YZ',
                             loc=(sx * (g + cw / 2), 0, 0), mat='hull_secondary')

        def ch(cc, nn, tl, sx=sx):
            if abs(nn.x) > 0.9:
                return [circle(0.165, tl((sx * hw, PY, tz)), 28)]
            return None
        cp = face_plates(ck, inset=0.022, thickness=th, chamfer=0.011, cut=0.03, holes=ch, min_area=0.01,
                         select=lambda cc, nn, ar, sx=sx: nn.z > -0.75 and nn.x * sx > -0.5 and nn.y < 0.9)
        # sloping brow of each cheek in signature paint
        assign_faces(cp, 'hull_accent', lambda p, n, f: n.y < -0.3 and n.z > 0.3 or (p.y < PY - 0.10 and p.z > tz + 0.02 and abs(n.x) < 0.5))
        xp = sx * (hw + th)
        panel_lines(cp, [[(xp, PY + 0.24, z0), (xp, PY + 0.24, roof)], [(xp, yf, z0 + 0.17), (xp, PY + 0.24, z0 + 0.17)]], normal=(sx, 0, 0), width=0.011, depth=0.011)
        S.append(bolts([(xp - sx * 0.002, y, z) for y, z in ((PY + 0.17, z0 + 0.23), (PY + 0.17, roof - 0.10), (PY - 0.12, z0 + 0.10), (PY + 0.12, z0 + 0.10), (yf + 0.11, z0 + 0.25),
                                                            (-0.07, z0 + 0.09), (-0.07, roof - 0.11))], r=0.012, normal=(sx, 0, 0)))
        S.append(armor_plate([(-0.03, -0.12), (0.03, -0.12), (0.03, 0.12), (-0.03, 0.12)], 0.006, 0.002, segs=1, loc=(xp - sx * 0.001, -0.09, z0 + 0.36), axis=(sx, 0, 0),
                             mat='hull_accent'))
        bevel_edges(ck, 0.014, 2)
        S += [ck, cp]
        # trunnion hub: bearing cap + rotary fuel coupling
        X = sx * hw
        S.append(lathe([(0, 0), (0.15, 0, 0.004), (0.15, 0.045, 0.01), (0.095, 0.06, 0.006), (0.095, 0.095, 0.008), (0.05, 0.10), (0, 0.10)], 20, fillet_segs=1,
                       axis=(sx, 0, 0), loc=(X, PY, tz), mat='metal_dark'))
        S.append(bolt_circle(0.122, 8, r=0.011, loc=(X + sx * 0.05, PY, tz), axis=(sx, 0, 0)))
        S.append(cylinder(0.042, 0.10, segs=14, bevel=0.006, bevel_segs=1, axis=(1, 0, 0), loc=(X + sx * 0.12, PY, tz), mat='copper'))
        S.append(sphere(0.052, 14, 8, loc=(X + sx * 0.155, PY, tz), mat='copper'))
        # headlight / status strip on the nose of each cheek
        ny = V((0, -(tz - z0 - 0.22), -0.02 * -1)).normalized()
        S.append(strip_light(cw - 0.10, 0.034, 0.014, loc=(sx * (g + cw / 2), yf + 0.01 - th + 0.004, (z0 + 0.20 + tz) / 2 + 0.03), axis=(0, -1, 0.04)))
        S.append(bolts([(sx * (g + cw / 2 + k * (cw / 2 - 0.05)), yf - th + 0.004, z0 + 0.27) for k in (-1, 1)], r=0.011, normal=(0, -1, 0.04)))
        # copper feed line: bottle valve side -> hull shoulder -> coupling
        S.append(pipe([(sx * (c['bx'] + 0.02), RACK_Y - 0.12, roof + 0.16), (sx * (hw - 0.10), 0.62, roof + 0.14), (sx * (hw - 0.02), 0.45, roof + 0.05),
                       (sx * (hw + 0.10), 0.06, roof - 0.06), (sx * (hw + 0.155), PY + 0.16, tz + 0.12), (sx * (hw + 0.155), PY, tz)],
                      0.026, segs=10, fillet=0.09, fillet_segs=3, mat='copper'))
        for p, ax in (((sx * (hw + 0.045), 0.185, roof - 0.02), (0.0, -1, -0.28)),):
            S.append(box((0.10, 0.05, 0.075), bevel=0.008, segs=1, loc=p, mat='metal_dark'))
    # ---- apron under the drum + splash lip
    S.append(extrude_polygon([(yw + 0.02, z0), (PY - 0.24, z0), (PY - 0.28, z0 + 0.045), (PY - 0.10, z0 + 0.075), (yw + 0.02, z0 + 0.12)], 2 * g + 0.02, plane='YZ', bevel=0.008,
                             mat='metal_dark'))
    # back wall seen past the drum
    S.append(vent((2 * g - 0.04, 0.14), slats=4, depth=0.03, loc=(0, yw + 0.004, roof - 0.31), axis=(0, -1, 0)))
    # ---- bottle rack
    S.append(box((2 * c['bx'] + 2 * c['br'] * 0.8, 0.46, 0.06), bevel=0.012, loc=(0, RACK_Y - 0.02, z0 + 0.09), mat='metal_dark'))
    for sx in (-1, 1):
        S.append(extrude_polygon([(0.45, z0 - 0.005), (0.72, z0 - 0.005), (RACK_Y + 0.18, z0 + 0.07), (RACK_Y + 0.18, z0 + 0.11), (0.45, z0 + 0.11)], 0.05, plane='YZ',
                                 bevel=0.006, segs=1, loc=(sx * c['bx'], 0, 0), mat='metal_dark'))
    zb = z0 + 0.115
    tl = math.radians(TILT)

    def on_bottle(x, z):                                 # rack frame -> world
        return (x, RACK_Y + z * math.sin(tl), zb + z * math.cos(tl))
    for sx in (-1, 1):
        bt = join(build_bottle(c['br'], c['bl'], sx, mk))
        xform(bt, rot=(-TILT, 0, 0), loc=(sx * c['bx'], RACK_Y, zb))
        S.append(bt)
    # clamp yoke holding both bottles to the hull
    for z in (0.36, c['bl'] * 0.62 - 0.07):
        for sx in (-1, 1):
            t = tube(c['br'] + 0.026, c['br'] - 0.004, 0.042, segs=26, mat='metal_dark')
            xform(t, rot=(-TILT, 0, 0), loc=on_bottle(sx * c['bx'], z))
            S.append(t)
        p = on_bottle(0, z)
        S.append(box((0.16, 0.12, 0.07), bevel=0.01, loc=(0, p[1], p[2]), rot=(-TILT, 0, 0), mat='metal_bare'))
        if z < 0.5:
            S.append(box((0.24, 0.26, 0.10), bevel=0.012, loc=(0, 0.80, p[2]), mat='metal_dark'))
    # manifold linking the two valves
    ztop = c['bl'] + 0.075
    a, b_ = on_bottle(-c['bx'], ztop), on_bottle(c['bx'], ztop)
    S.append(cylinder(0.022, between=(a, b_), segs=10, mat='copper'))
    S.append(lathe([(0, 0), (0.045, 0, .004), (0.045, 0.05, .006), (0.075, 0.055, .004), (0.075, 0.095, .008), (0, 0.095)], 16, fillet_segs=1,
                   axis=(0, -1, 0.35), loc=(0, a[1] - 0.01, a[2]), mat='metal_bare'))
    S.append(cylinder(0.06, 0.006, segs=16, axis=(0, -1, 0.35), loc=off((0, a[1] - 0.01, a[2]), V((0, -1, .35)).normalized(), 0.097), mat='glass_dark'))
    for sx in (-1, 1):                                   # drop from each valve to the feed line
        q = on_bottle(sx * c['bx'], ztop)
        S.append(pipe([q, (q[0], q[1] - c['br'] - 0.06, q[2] + 0.0), (sx * (c['bx'] + 0.02), RACK_Y - 0.12 - c['br'] * 0.6, roof + 0.32),
                       (sx * (c['bx'] + 0.05), 0.66, roof + 0.13)], 0.024, segs=10, fillet=0.09, fillet_segs=3, mat='copper'))
    if mk == 3:                                          # two booster bottles outboard, lower
        for sx in (-1, 1):
            bt = join(build_bottle(0.175, 0.86, sx, mk, small=True))
            xform(bt, rot=(-TILT, 0, 0), loc=(sx * 0.86, 0.66, zb - 0.02))
            S.append(bt)
            S.append(box((0.36, 0.30, 0.05), bevel=0.01, loc=(sx * 0.80, 0.66, zb - 0.035), mat='metal_dark'))
            t = tube(0.198, 0.172, 0.04, segs=22, mat='metal_dark')
            xform(t, rot=(-TILT, 0, 0), loc=(sx * 0.86, 0.66 + 0.42 * math.sin(tl), zb + 0.40))
            S.append(t)
            S.append(hose([(sx * 0.86, 0.66 + 0.14, zb + 0.95), (sx * 0.80, 0.60, zb + 1.05), (sx * 0.68, 0.45, roof + 0.05)], r=0.024, segs=6, pitch=0.05))
    # ---- exhaust stacks
    vents = []
    h = {1: 1.27, 2: 1.24, 3: 1.22}[mk]
    if mk < 3:
        spots = [(-hw + 0.16, 0.70)] if mk == 1 else [(-hw + 0.15, 0.68), (hw - 0.15, 0.68)]
    else:
        spots = [(-hw + 0.17, 0.10), (hw - 0.17, 0.10)]
    for x, y in spots:
        zs = roof - (0.20 if mk < 3 else 0.06)
        st = join(build_stack(mk, h * (0.85 if mk == 3 else 1.0)))
        lean = -14 if mk == 3 else 0
        xform(st, rot=(lean, 0, 0), loc=(x, y, zs))
        S.append(st)
        hh = h * (0.85 if mk == 3 else 1.0)
        vents.append((x, y - hh * math.sin(math.radians(lean)), zs + hh * math.cos(math.radians(lean))))
    info['vents'] = vents
    if mk == 3:                                          # side skirts standing off the flanks
        for sx in (-1, 1):
            sk = armor_plate([(-0.62, -0.12), (0.36, -0.12), (0.42, -0.04), (0.42, 0.06), (0.36, 0.12), (-0.50, 0.12), (-0.62, 0.02)], 0.034, 0.011,
                             holes=[fillet_path(rect_points(0.07, 0.10, center=(-0.02 + 0.115 * k, 0.0)), 0.02, 2, closed=True) for k in range(3)], mat='hull_primary')
            sk = join([sk, armor_plate([(-0.53, -0.055), (-0.14, -0.055), (-0.10, -0.015), (-0.10, 0.02), (-0.50, 0.02), (-0.53, -0.01)], 0.008, 0.003, segs=1,
                                       loc=(0, 0, 0.032), mat='hull_accent'),
                       bolts([(-0.54, 0.055, 0.033), (-0.10, 0.075, 0.033), (0.355, 0.07, 0.033), (0.355, -0.07, 0.033), (-0.56, -0.085, 0.033)], r=0.012),
                       box((0.46, 0.17, 0.02), loc=(0.10, 0, -0.012), mat='metal_dark'),
                       box((0.05, 0.12, 0.09), loc=(-0.42, 0, -0.04), mat='metal_dark'), box((0.05, 0.12, 0.16), loc=(0.28, 0, -0.07), mat='metal_dark')])
            if sx > 0:
                xform(sk, axis=(1, 0, 0), loc=(hw + 0.075, 0, z0 + 0.12))
            else:
                sk = mirrored(xform(sk, axis=(1, 0, 0), loc=(hw + 0.075, 0, z0 + 0.12)), 'X')
            S.append(sk)
    return S, info


# =============================================================================================
# nozzles (pitch)
# =============================================================================================

def build_nozzle(R, L, slots=8):
    """One plasma nozzle along +Z.  (static shroud parts, barrel mesh, throat glow, hot liner)."""
    S = [lathe([(0, 0), (R * 1.42, 0), (R * 1.42, 0.05, 0.008), (R * 1.16, 0.06), (R * 1.12, 0.26), (R * 1.0, 0.27), (0, 0.27)], 24, fillet_segs=1,
               mat='metal_dark'),
         bolt_circle(R * 1.28, 10, r=0.011, loc=(0, 0, 0.05)),
         lathe([(R * 1.05, 0.07)] + [q for k in range(5) for q in ((R * 1.05, 0.081 + k * 0.036), (R * 1.5, 0.085 + k * 0.036), (R * 1.5, 0.095 + k * 0.036),
                                                                   (R * 1.05, 0.099 + k * 0.036))] + [(R * 1.05, 0.25)], 24, cap=False, mat='metal_bare')]
    z0, z1 = 0.255, L - 0.20
    n = z1 - z0
    sh = tube(R * 1.27, R * 1.15, n, segs=24, mat='metal_dark')
    rows = 3
    cu = []
    for k in range(rows):
        s_ = box((R * 2.9, 0.034, n / rows - 0.055), loc=(0, 0, -n / 2 + n / rows * (k + 0.5)))
        cu += radial_array(s_, slots // 2, angle=180 - 360 / slots, start=(180 / slots if k % 2 else 0), join=False)
    cut(sh, cu, mat='metal_dark')
    S.append(xform(sh, loc=(0, 0, (z0 + z1) / 2)))
    for z, w in ((z0 + 0.012, 0.03), (z1 - 0.012, 0.034)):
        S.append(tube(R * 1.36, R * 1.2, w, segs=24, loc=(0, 0, z), mat='metal_bare'))
    hot = tube(R * 1.02, R * 0.95, n - 0.05, segs=24, loc=(0, 0, (z0 + z1) / 2), mat='emissive_primary')
    b = lathe([(0, 0.24), (R * 0.92, 0.24), (R * 0.92, L - 0.19), (R * 0.84, L - 0.15), (R * 0.95, L - 0.10), (R * 1.24, L - 0.050), (R * 1.38, L - 0.046, 0.006), (R * 1.38, L - 0.012, 0.006), (R * 1.31, L - 0.008), (R * 1.29, L),
               (R * 1.18, L, 0.004), (R * 0.72, L - 0.13), (R * 0.70, L - 0.17), (0, L - 0.17)], 28, fillet_segs=2, mat='metal_heat')
    assign_faces(b, 'carbon', lambda p, n_, f: p.z < L - 0.128 and math.hypot(p.x, p.y) < R * 0.73 and p.z > L - 0.2)
    assign_faces(b, 'metal_dark', lambda p, n_, f: p.z > L - 0.052 and math.hypot(p.x, p.y) > R * 1.28)
    throat = lathe([(0, L - 0.16), (R * 0.62, L - 0.16), (R * 0.62, L - 0.150), (R * 0.2, L - 0.10), (0, L - 0.09)], 18, mat='emissive_primary')
    return S, b, throat, hot


def build_pitch(mk, c):
    tz, g, th, rd = c['tz'], c['gap'], c['plate'], c['drum']
    S, barrels, throats, hots, pilots = [], [], [], [], []
    w = g - 0.012
    # trunnion drum with ribs
    prof = [(0, -w), (rd - 0.03, -w, 0.01), (rd, -w + 0.02, 0.008), (rd, -w + 0.06)]
    prof += [(rd - 0.018, -w + 0.066), (rd - 0.018, w - 0.066), (rd, w - 0.06), (rd, w - 0.02, 0.008), (rd - 0.03, w, 0.01), (0, w)]
    S.append(lathe(prof, 36, fillet_segs=2, axis=(1, 0, 0), loc=(0, PY, tz), mat='metal_dark'))
    S.append(cylinder(0.08, 2 * g + 0.10, segs=16, axis=(1, 0, 0), loc=(0, PY, tz), mat='metal_bare'))
    # curved mantlet over the top of the drum (angles in the YZ plane: 0 = front, 90 = up)
    m = arc_plate(rd - 0.004, th + 0.004, 46, 122, 2 * w - 0.15, z=-(w - 0.075), bevel=0.01)
    xform(m, axis=(-1, 0, 0), loc=(0, PY, tz))           # local X -> -Y, local Y -> +Z
    S.append(m)
    S.append(heat_sink((min(2 * w - 0.32, 0.46), 0.15, 0.055), fins=9, loc=(0, PY + 0.035, tz + rd + th - 0.006)))
    y0 = PY - rd + 0.09
    for i, (nx, nz, R) in enumerate(c['nozz']):
        L = c['tip'] + y0
        s, b, t, h = build_nozzle(R, L)
        for lst, objs in ((S, s), (barrels, [b]), (throats, [t]), (hots, [h])):
            xform(objs, axis=(0, -1, 0), loc=(nx, y0, tz + nz))
            lst += objs
    n0 = c['nozz'][0]
    # mantlet block behind the flanges so every nozzle roots in armour
    xs = [n[0] for n in c['nozz']]
    zs = [n[1] for n in c['nozz']]
    Rm = c['nozz'][0][2] * 1.42 + 0.03
    if mk < 3:
        ol = cut_rect_points(max(xs) - min(xs) + 2 * Rm, 2 * Rm, 0.07)
    else:
        x1, zl, zh = max(xs) + Rm, min(zs) - Rm, max(zs) + Rm
        ol = [(-x1 + 0.07, zl), (x1 - 0.07, zl), (x1, zl + 0.07), (x1, zl + 0.26), (Rm, zh - 0.06), (Rm - 0.07, zh), (-Rm + 0.07, zh), (-Rm, zh - 0.06), (-x1, zl + 0.26),
              (-x1, zl + 0.07)]
    S.append(armor_plate(ol, 0.20, 0.016, loc=(0, y0 + 0.17, tz), axis=(0, -1, 0), mat='hull_secondary'))
    # ---- pilot lights: gas tube under / beside the shroud, bent towards the nozzle mouth
    R = n0[2]
    pil = [(0.0, -1)] if mk != 2 else [(0.0, -1)]
    pil = {1: [(R * 1.02, -R * 1.45)], 2: [(0.0, -R * 1.05)], 3: [(0.0, -0.06 - R * 0.95)]}[mk]
    for px, pz in pil:
        z = tz + pz
        yt = -c['tip'] - 0.005
        S.append(pipe([(px, y0 - 0.02, z), (px, yt + 0.12, z)], 0.017, segs=10, mat='copper'))
        S.append(lathe([(0.0, 0), (0.024, 0, .003), (0.024, 0.05, .003), (0.034, 0.06), (0.034, 0.115, .003), (0.026, 0.115), (0.022, 0.06), (0, 0.06)], 14, fillet_segs=1,
                       axis=(0, -1, 0), loc=(px, yt + 0.13, z), mat='metal_bare'))
        for yy in (y0 - 0.34, yt + 0.30):
            S.append(box((0.055, 0.03, 0.055), bevel=0.006, segs=1, loc=(px, yy, z), mat='metal_dark'))
            tgt = min(c['nozz'], key=lambda n: math.hypot(n[0] - px, n[1] - pz))
            S.append(cylinder(0.011, between=((px, yy, z), (tgt[0] + (px - tgt[0]) * 0.35, yy, tz + tgt[1] + (pz - tgt[1]) * 0.35)), segs=6, mat='metal_dark'))
        fl = lathe([(0, 0), (0.017, 0.012), (0.021, 0.035), (0.015, 0.075), (0.006, 0.115), (0, 0.135)], 10, axis=(0, -1, 0), loc=(px, yt + 0.06, z),
                   mat='emissive_primary')
        pilots.append(fl)
        c['pilot'] = (px, yt - 0.03, z)
    # fuel pigtails from the drum into the breech
    for sx in (-1, 1):
        S.append(hose([(sx * (w - 0.06), PY - rd * 0.72, tz - rd * 0.62), (sx * (w - 0.03), PY - rd - 0.05, tz - rd * 0.72 - 0.02),
                       (sx * (abs(xs[0]) + R * 0.95), y0 - 0.20, tz + n0[1] - R * 1.1), (sx * (abs(xs[0]) + R * 0.7), y0 - 0.27, tz + n0[1] - R * 0.8)],
                      r=0.022, segs=6, pitch=0.042))
    # ---- blast hood (Mk II+): stands over the shrouds on struts
    if mk >= 2:
        top = max(n[1] for n in c['nozz']) + R * 1.5 + 0.045
        ww = (max(xs) + R * 1.25) if mk == 2 else 0.20
        y1, y2 = y0 - 0.02, -c['tip'] + 0.36
        hood = extrude_polygon([(-ww, 0), (-ww + 0.09, 0.075), (ww - 0.09, 0.075), (ww, 0), (ww, -0.055), (ww - 0.03, -0.055), (ww - 0.032, -0.012),
                                (ww - 0.10, 0.043), (-ww + 0.10, 0.043), (-ww + 0.032, -0.012), (-ww + 0.03, -0.055), (-ww, -0.055)], y1 - y2, plane='XZ', bevel=0.006,
                               loc=(0, (y1 + y2) / 2, tz + top), mat='hull_primary')
        S.append(hood)
        S.append(armor_plate(cut_rect_points(2 * ww - 0.26, 0.20, 0.03), 0.010, 0.004, loc=(0, y1 - 0.17, tz + top + 0.074), mat='hull_accent'))
        S.append(box((2 * ww - 0.19, 0.045, 0.012), bevel=0.003, segs=1, loc=(0, y2 + 0.035, tz + top + 0.076), mat='hazard'))
        for sx in (-1, 1):
            S.append(bolts([(sx * (ww - 0.115), y, tz + top + 0.0745) for y in (y1 - 0.04, (y1 + y2) / 2, y2 + 0.09)], r=0.010))
            for y in (y1 - 0.06, y2 + 0.10):
                S.append(box((0.022, 0.05, 0.11), bevel=0.004, segs=1, loc=(sx * (ww - 0.05 if mk == 3 else xs[1]), y, tz + top - 0.02), mat='metal_dark'))
    return S, barrels, throats, hots, pilots, y0


# =============================================================================================

def build(mk):
    c = CFG[mk]
    tz = c['tz']
    r = root(f'tower_scorch_mk{mk}')
    base = build_base(mk, c)
    gf, gw = extract_material(base, 'emissive_primary'), extract_material(base, 'emissive_secondary')
    part('base', base, parent=r)
    part('glow_furnace', gf, parent=r, origin=(0, 0, 0.55))
    if gw is not None:
        part('glow_warn', gw, parent=r, origin=(0, 0, 0.26))

    S, info = build_hull(mk, c)
    hull = join(S)
    gl = extract_material(hull, 'emissive_primary')
    yaw = part('yaw', hull, parent=r, origin=(0, 0, YAW_Z))
    part('glow_fuel', gl, parent=yaw, origin=(0, RACK_Y, tz))
    part('spin_fan', info['fan'][0], parent=yaw, origin=info['fan'][1], props={'axis': 'Z', 'speed': 14.0})
    for i, v in enumerate(info['vents']):
        empty('fx_vent' if i == 0 else f'fx_vent{i + 1}', v, parent=yaw)

    S, barrels, throats, hots, pilots, y0 = build_pitch(mk, c)
    pitch = part('pitch', S, parent=yaw, origin=(0, PY, tz))
    part('glow_heat', hots, parent=pitch, origin=(0, y0, tz))
    part('glow_pilot', pilots, parent=pitch, origin=c['pilot'])
    empty('fx_pilot', c['pilot'], parent=pitch)
    order = sorted(range(len(barrels)), key=lambda i: c['nozz'][i][0])
    for k, i in enumerate(order, start=1):
        nx, nz, _ = c['nozz'][i]
        b = part(f'barrel{k}', barrels[i], parent=pitch, origin=(nx, y0, tz + nz))
        part(f'glow_throat{k}', throats[i], parent=b, origin=(nx, -c['tip'] + 0.15, tz + nz))
        empty(f'muzzle{k}', (nx, -c['tip'], tz + nz), parent=pitch)
    mz = sum(n[1] for n in c['nozz']) / len(c['nozz'])
    empty('fx_main', (0, -c['tip'], tz + mz), parent=pitch)
    return r


if __name__ == '__main__':
    for mk in (1, 2, 3):
        name = f'tower_scorch_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0xf0702a, 0xff7a30)                   # Scorch orange (preview tint only)
        finish(build(mk), name, kind='tower', focus=(0.1, -0.75, CFG[mk]['tz']), zoom=2.1)
