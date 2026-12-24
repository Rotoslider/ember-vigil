"""Lance tower, Mk I / II / III  ->  public/models/tower_lance_mk{1,2,3}.glb

Sustained single-target beam: a tall, slender focusing spire.  Three flying-buttress fins carry a
mast wrapped in capacitor rings; on top a gimbal fork holds the lens stack - an emitter housing, a row
of lenses on three converging rails and a spinning magnet ring - that narrows down to the beam tip.

    Mk I   3 capacitor rings, 3 lenses
    Mk II  taller, 4 rings, 4 lenses, tip prongs, orbiting mast halo
    Mk III taller again, 5 rings, 5 lenses, counter-rotating magnet rings, horned fork, secondary fins

    .tools/blender/blender -b --python assets/blender/towers/lance.py [-- --only mk3]

Node tree
    tower_lance_mk<n>
    |- base, glow_caps (capacitor rings, fin edges), glow_warn (Mk II+)
    |- spin_halo          Mk II+ mast halo {axis: Z, speed}
    `- yaw                swivel collar, fork, power pack                pivot (0, 0, tz - 1.06 k)
       |- glow_fork, fx_vent
       `- pitch           emitter, rails, lens cells                     pivot (0, 0, tz)
          |- spin_gimbal(, 2)   magnet rings {axis: Y, speed}
          |- anim_focus   sliding focus lens {motion: slide, axis: Y, dist: -0.09}
          |- glow_core    beam core rod and emitter band
          |- glow_lens    lens rims, tip ring
          `- muzzle1, fx_main, fx_charge
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _towers_a_kit import *  # noqa: E402,F401,F403

CFG = {
    1: dict(tz=3.50, zf=1.72, caps=3, cap_r=0.47, lenses=3, tip=1.30, k=1.0, th=0.022, fin_w=0.12, prongs=0, horn=0.0, halo=None, foot=1.55),
    2: dict(tz=4.10, zf=1.98, caps=4, cap_r=0.51, lenses=4, tip=1.40, k=1.07, th=0.026, fin_w=0.14, prongs=3, horn=0.16, halo=0.74, foot=1.61),
    3: dict(tz=4.75, zf=2.28, caps=5, cap_r=0.55, lenses=5, tip=1.48, k=1.15, th=0.030, fin_w=0.16, prongs=3, horn=0.42, halo=0.86, foot=1.70),
}
FINS = (90, 210, 330)
GAP = 0.47                      # half gap of the fork


def curve(pts, n=5):
    return smooth_path(pts, samples=n)


def at(P, t):
    """Point at parameter t (0..1, by index) on a dense polyline."""
    f = max(0.0, min(1.0, t)) * (len(P) - 1)
    i = min(int(f), len(P) - 2)
    k = f - i
    return tuple(a + (b - a) * k for a, b in zip(P[i], P[i + 1]))


def band(O, I, t0, t1, f0, f1, n=8):
    """2D outline of a patch between the outer and inner fin curves."""
    ts = [t0 + (t1 - t0) * i / n for i in range(n + 1)]
    mix = lambda t, f: tuple(a + (b - a) * f for a, b in zip(at(I, t), at(O, t)))
    return [mix(t, f1) for t in ts] + [mix(t, f0) for t in reversed(ts)]


# =============================================================================================
# base
# =============================================================================================

def build_fin(mk, c, scale=1.0, small=False):
    """A flying buttress in the XZ plane, foot at +X."""
    zf, w, R = c['zf'] * scale, c['fin_w'] * (0.72 if small else 1.0), c['foot'] if not small else 1.28
    O = curve([(R - 0.02, 0.10), (R - 0.14, 0.34), (R * 0.60, zf * 0.50), (0.50, zf * 0.80), (0.36, zf)], 3 if small else 4)
    I = curve([(R - 0.50, 0.10), (R - 0.52, 0.22), (R * 0.36, zf * 0.42), (0.30, zf * 0.72), (0.20, zf)], 3 if small else 4)
    P = [extrude_polygon(O + I[::-1], w, plane='XZ', bevel=0.012, segs=1, mat='hull_secondary')]
    if small:
        segs = ((0.18, 0.86),)
    else:
        segs = ((0.10, 0.40), (0.425, 0.70), (0.725, 0.95))
    for k, (t0, t1) in enumerate(segs):
        pl = armor_plate(band(O, I, t0, t1, 0.14, 0.80, 5 if small else 6), c['th'], 0.009, segs=1, axis=(0, -1, 0), loc=(0, -w / 2 + 0.003, 0), mat='hull_primary')
        P += [pl, mirrored(pl, 'Y')]
    if not small:                                       # bolts, accent inserts and a lightening slot detail per side
        ac = armor_plate(band(O, I, 0.455, 0.67, 0.36, 0.56), 0.006, 0.002, segs=1, axis=(0, -1, 0), loc=(0, -(w / 2 + c['th']), 0), mat='hull_accent')
        P += [ac, mirrored(ac, 'Y')]
        for sy in (-1, 1):
            y = sy * (w / 2 + c['th'] + 0.001)
            q = []
            for t in (0.135, 0.37, 0.92) if mk < 3 else (0.135, 0.92):
                for f in (0.24, 0.70):
                    a, b = at(I, t), at(O, t)
                    q.append((a[0] + (b[0] - a[0]) * f, y, a[1] + (b[1] - a[1]) * f))
            P.append(bolts(q, r=0.012, normal=(0, sy, 0)))
    # spine: accent rail with a light channel along the outer edge
    pts = [(p[0], 0, p[1]) for p in (at(O, 0.16 + 0.80 * i / 10) for i in range(11))]
    ww = w * 0.40
    if small:                                            # plain capping rail: a groove this narrow only reads as wear
        P.append(sweep([(-ww, -0.012), (ww, -0.012), (ww, 0.010), (ww - 0.012, 0.022), (-ww + 0.012, 0.022), (-ww, 0.010)], pts, mat='hull_accent'))
    else:
        P.append(sweep([(-ww, -0.012), (ww, -0.012), (ww, 0.014), (ww - 0.008, 0.022), (0.020, 0.022), (0.020, 0.010), (-0.020, 0.010), (-0.020, 0.022), (-ww + 0.008, 0.022),
                        (-ww, 0.014)], pts, mat='hull_accent'))
    if not small:
        P.append(sweep([(-0.019, 0.004), (0.019, 0.004), (0.019, 0.017), (-0.019, 0.017)], pts[3:-1], mat='emissive_primary'))
        P.append(sweep([(-0.019, 0.004), (0.019, 0.004), (0.019, 0.018), (-0.019, 0.018)], pts[1:3] + [pts[3]], mat='metal_dark'))
    # foot: clevis block, pad with hazard ring, levelling jack
    if not small:
        fr = 0.17 + 0.01 * mk
        xf = R - 0.02 - 0.12
        P.append(box((0.34, w + 0.12, 0.16), bevel=0.014, loc=(xf - 0.05, 0, 0.17), mat='metal_dark'))
        foot = lathe([(0, 0), (fr, 0, 0.01), (fr, 0.045, 0.01), (0.12, 0.085, 0.008), (0.12, 0.11), (0, 0.11)], 18, fillet_segs=1, loc=(xf, 0, 0), mat='metal_dark')
        assign_faces(foot, 'hazard', lambda p, n, f: n.z > 0.25 and 0.03 < p.z < 0.09)
        P.append(foot)
        P.append(cylinder(0.04, w + 0.17, segs=12, bevel=0.006, bevel_segs=1, axis=(0, 1, 0), loc=(xf - 0.05, 0, 0.18), mat='metal_bare'))
        # tie strut from the mast root to the fin
        a, b = at(I, 0.42), (0.25, 0.60)
        b, a = V((b[0], 0, b[1])), V((a[0] + 0.03, 0, a[1]))
        P.append(cylinder(0.036 + 0.002 * mk, between=(b, b.lerp(a, 0.58)), segs=12, bevel=0.006, bevel_segs=1, mat='metal_dark'))
        P.append(cylinder(0.020 + 0.002 * mk, between=(b.lerp(a, 0.5), a), segs=10, mat='metal_bare'))
        if mk >= 2:
            p = at(O, 0.13)
            P.append(warning_light(0.03, 0.045, cage=False, loc=(p[0] - 0.01, 0, p[1]), axis=(0.8, 0, 0.6)))
    return P


def build_can(mk, c):
    """Capacitor can at +X between two fins: finned body, ceramic terminals, window strip."""
    r, h, x = 0.15 + 0.01 * mk, 0.50 + 0.09 * mk, 0.74
    z = 0.17
    P = [lathe([(0, 0), (r + 0.02, 0, 0.006), (r + 0.02, 0.05, 0.006), (r, 0.056), (r, h * 0.70), (r + 0.012, h * 0.71, 0.004), (r + 0.012, h * 0.80, 0.004),
                (r, h * 0.81), (r, h - 0.03, 0.02), (r * 0.6, h, 0.008), (0, h)], 20, fillet_segs=1, loc=(x, 0, z), mat='hull_primary')]
    assign_faces(P[0], 'hull_accent', lambda p, n, f: h * 0.70 < p.z - z < h * 0.807)
    assign_faces(P[0], 'metal_dark', lambda p, n, f: p.z - z < 0.058 or p.z - z > h - 0.012)
    for a in (-38, 38):                                 # glowing charge windows
        n = pol(1, a)
        P.append(xform(strip_light(h * 0.44, 0.042, 0.014), spin=90, axis=n, loc=(x + (r - 0.004) * n[0], (r - 0.004) * n[1], z + h * 0.385)))
    P.append(armor_plate(cut_rect_points(0.10, h * 0.40, 0.02), 0.012, 0.004, segs=1, axis=(1, 0, 0), loc=(x + r - 0.006, 0, z + h * 0.385), mat='metal_dark'))
    P.append(bolts([(x + r + 0.006, 0, z + h * (0.385 + s * 0.15)) for s in (-1, 0, 1)], r=0.012, normal=(1, 0, 0)))
    for sy in (-1, 1):                                  # terminals and leads to the mast
        zt = z + h - 0.01
        P.append(lathe([(0.0, 0), (0.034, 0), (0.034, 0.02), (0.022, 0.024), (0.034, 0.036), (0.022, 0.048), (0.032, 0.058), (0.02, 0.07), (0.012, 0.075), (0.012, 0.10), (0, 0.10)],
                       12, loc=(x, sy * r * 0.42, zt), mat='ceramic'))
        P.append(pipe([(x, sy * r * 0.42, zt + 0.09), (x - 0.10, sy * r * 0.42, zt + 0.22), (0.42, sy * 0.05, zt + 0.24), (0.24, sy * 0.05, zt + 0.12)], 0.016, segs=6, curve=True, samples=3,
                      mat='rubber'))
    P.append(box((0.24, 0.16, 0.10), bevel=0.01, loc=(0.52, 0, z + 0.04), mat='metal_dark'))
    return P


def cap_ring(r, h=0.10, wraps=9):
    """Capacitor ring around +Z: grooved dark hoop with copper windings, a light band and ceramic spokes."""
    w = 0.085
    P = [lathe([(r - w, -h / 2), (r, -h / 2, 0.012), (r, -0.017), (r - 0.012, -0.015), (r - 0.012, 0.015), (r, 0.017), (r, h / 2, 0.012), (r - w, h / 2)], 32, closed=True,
               fillet_segs=1, mat='metal_dark'),
         tube(r - 0.004, r - 0.03, 0.026, segs=32, mat='emissive_primary')]
    wr = [box((w + 0.024, 0.055, h + 0.022), loc=(r - w / 2, 0, 0), mat='copper')]
    P.append(radial_array(wr[0], wraps, start=180 / wraps))
    for a in (30, 150, 270):
        P.append(cylinder(0.022, segs=8, between=(pol(0.12, a), pol(r - w + 0.01, a)), mat='ceramic'))
        P.append(cylinder(0.034, segs=8, between=(pol(0.20, a), pol(0.225, a)), mat='ceramic'))
    return P


def build_base(mk, c):
    S = []
    yz = c['tz'] - 1.06 * c['k']
    # ---- foundation: stepped disc, bolt ring, low armour skirt between the fins
    S.append(lathe([(0, 0), (1.16, 0, 0.012), (1.16, 0.08, 0.014), (1.07, 0.085), (1.05, 0.165, 0.012), (0.80, 0.165), (0.5, 0.165), (0, 0.165)], 48, fillet_segs=1, mat='hull_secondary'))
    S.append(tube(1.172, 1.14, 0.03, segs=48, loc=(0, 0, 0.03), mat='metal_dark'))
    for a in (270, 30, 150):
        S.append(arc_plate(1.055, c['th'] + 0.008, a - 44, a + 44, 0.085, z=0.088, r_top=1.03, bevel=0.008, segs=8, mat='hull_primary'))
        S.append(arc_plate(1.055 + c['th'] + 0.004, 0.006, a - 14, a + 14, 0.03, z=0.112, r_top=1.043 + c['th'] + 0.004, bevel=0, mat='hull_accent'))
        S.append(bolts([pol(0.97, a + d, 0.165) for d in (-34, -20, 20, 34)], r=0.016))
        for s_ in (-1, 1):                               # deck plates either side of each can
            a0, a1 = sorted((a + s_ * 18, a + s_ * 47))
            S.append(arc_plate(0.46, 0.50, a0, a1, 0.022, z=0.162, bevel=0.006, segs=4, mat='hull_primary'))
            S.append(arc_plate(0.80, 0.045, a0 + 4, a1 - 4, 0.006, z=0.183, bevel=0, segs=3, mat='hull_accent'))
        S.append(arc_plate(0.93, 0.05, a - 13, a + 13, 0.008, z=0.163, bevel=0, segs=4, mat='hazard'))
        # mast armour between the fins
        S.append(arc_plate(0.285, c['th'], a - 42, a + 42, c['zf'] - 0.88, z=0.56, r_top=0.265, bevel=0.009, segs=6, mat='hull_primary'))
        zz = 0.56 + (c['zf'] - 0.88) * 0.72
        S.append(arc_plate(0.272 + c['th'], 0.006, a - 30, a + 30, 0.05, z=zz, bevel=0, segs=5, mat='hull_accent'))
        S.append(bolts([pol(0.272 + c['th'], a + d, z) for d in (-33, 33) for z in (0.64, c['zf'] - 0.40)], r=0.012, normal=pol(1, a)))
        S.append(xform(strip_light(0.26, 0.036, 0.014), spin=90, axis=pol(1, a), loc=pol(0.270 + c['th'], a, zz - 0.24)))
    # ---- mast: machined root, ribbed column, ceramic insulator stack through the capacitor rings
    zc0 = c['zf'] + 0.14
    n = c['caps']
    pitch = (yz - 0.17 - zc0) / (n - 1)
    prof = [(0, 0.16), (0.40, 0.16, 0.012), (0.40, 0.22, 0.012), (0.30, 0.30, 0.03), (0.25, 0.46), (0.235, 0.75)]
    prof += [(0.22, 1.25), (0.20, c['zf'] - 0.10), (0.20, c['zf'] + 0.02), (0.14, c['zf'] + 0.04), (0, c['zf'] + 0.04)]
    mast = lathe(prof, 24, fillet_segs=1, mat='metal_dark')
    S.append(mast)
    S.append(bolt_circle(0.355, 9, r=0.015, loc=(0, 0, 0.22)))
    S.append(lathe([(0.19, c['zf'] - 0.20), (0.40, c['zf'] - 0.19, 0.01), (0.40, c['zf'] - 0.10, 0.012), (0.30, c['zf'] - 0.01, 0.01), (0.30, c['zf'] + 0.03, 0.008), (0.13, c['zf'] + 0.035)], 32,
                   cap=False, fillet_segs=1, mat='hull_primary'))
    S.append(bolt_circle(0.352, 9, r=0.012, start=20, loc=(0, 0, c['zf'] - 0.05), washer=False))
    # insulator column
    ip = [(0.0, c['zf']), (0.115, c['zf'])]
    z = c['zf'] + 0.03
    while z < yz - 0.12:
        ip += [(0.115, z), (0.165, z + 0.022), (0.165, z + 0.030), (0.115, z + 0.046)]
        z += 0.085
    ip += [(0.115, yz - 0.06), (0, yz - 0.06)]
    S.append(lathe(ip, 14, mat='ceramic'))
    for k in range(n):
        q = c['cap_r'] * (1.0 - 0.24 * k / max(1, n - 1))
        S.append(xform(join(cap_ring(q, 0.10, 9)), loc=(0, 0, zc0 + k * pitch), rot=(0, 0, 20 * k)))
    # bus bars tying the rings together
    for a in (90, 210, 330):
        r0, r1 = c['cap_r'] - 0.04, c['cap_r'] * 0.76 - 0.04
        S.append(cylinder(0.014, segs=6, between=(pol(r0, a, zc0 - 0.10), pol(r1, a, yz - 0.10)), mat='metal_bare'))
    # bearing race under the turret
    S.append(lathe([(0.10, yz - 0.10), (0.24, yz - 0.10, 0.01), (0.31, yz - 0.045, 0.008), (0.31, yz - 0.012, 0.006), (0.27, yz), (0.10, yz)], 36, cap=False, fillet_segs=1, mat='metal_dark'))
    S.append(gear_ring(0.265, teeth=20, depth=0.022, height=0.03, width=0.03, loc=(0, 0, yz - 0.0), mat='metal_bare'))
    # ---- fins and capacitor cans
    fin = join(build_fin(mk, c))
    S.append(join([xform(copy(fin), rot=(0, 0, a)) for a in FINS]))
    delete(fin)
    can = join(build_can(mk, c))
    S.append(join([xform(copy(can), rot=(0, 0, a)) for a in (270, 30, 150)]))
    delete(can)
    if mk == 3:                                          # secondary fins outboard of two of the cans' neighbours
        sf = join(build_fin(mk, c, scale=0.50, small=True))
        S.append(join([xform(copy(sf), rot=(0, 0, a)) for a in (62, 118, 182, 238, 302, 358)]))
        delete(sf)
    # service conduit up the rear of the mast
    S.append(hose([(0.12, 0.40, 0.17), (0.14, 0.32, 0.45), (0.13, 0.24, 0.9), (0.12, 0.22, c['zf'] - 0.18)], r=0.028, segs=6, pitch=0.09))
    return S, (zc0, pitch, yz)


# =============================================================================================
# fork (yaw)
# =============================================================================================

def build_fork(mk, c, yz):
    tz, th = c['tz'], c['th']
    zb = yz + 0.16
    S = [lathe([(0.10, yz + 0.017), (0.30, yz + 0.017), (0.33, yz + 0.035, 0.008), (0.33, yz + 0.095, 0.012), (0.24, yz + 0.15, 0.012), (0.24, zb + 0.02), (0.10, zb + 0.02)], 36, cap=False, fillet_segs=1,
               mat='metal_dark'),
         bolt_circle(0.285, 10, r=0.012, loc=(0, 0, yz + 0.122), start=18)]
    g, h = GAP, c['horn']
    R = [(0.20, zb), (0.40, zb + 0.05), (g + 0.13, zb + 0.32), (g + 0.17, tz - 0.12), (g + 0.17, tz + 0.12), (g + 0.12 + h * 0.10, tz + 0.27 + h * 0.6), (g + 0.05 + h * 0.10, tz + 0.33 + h),
         (g + 0.02, tz + 0.20), (g, tz + 0.10), (g, zb + 0.42), (0.30, zb + 0.22)]
    U = R + [(-x, z) for x, z in reversed(R)]
    yoke = extrude_polygon(U, 0.25, plane='XZ', mat='hull_secondary')

    def holes(cc, nn, tl):
        if abs(nn.x) > 0.95 and abs(cc.z - tz) < 0.2:
            return [circle(0.095, tl((cc.x, 0, tz)), 20)]
        return None
    pl = face_plates(yoke, inset=0.024, thickness=th, chamfer=0.009, segs=1, cut=0.02, min_area=0.008, holes=holes,
                     select=lambda cc, nn, ar: abs(nn.y) > 0.9 or (nn.x * cc.x > 0 and abs(cc.x) > 0.3 and nn.z > -0.75) or (h > 0.1 and cc.z > tz + 0.2))
    for s in (-1, 1):                                    # break the U-shaped cheeks into shoulder / arm / horn plates
        y = s * (0.125 + th)
        panel_lines(pl, [[(-1, y, tz - 0.28), (1, y, tz - 0.28)], [(-1, y, tz + 0.16), (1, y, tz + 0.16)], [(0, y, zb), (0, y, zb + 0.3)]], normal=(0, s, 0), width=0.012, depth=0.012)
    assign_faces(pl, 'hull_accent', lambda p, n, f: p.z > tz + 0.166)
    bevel_edges(yoke, 0.012, 2)
    S += [yoke, pl]
    for sx in (-1, 1):
        X = sx * (g + 0.17)
        S.append(lathe([(0, 0), (0.088, 0), (0.088, 0.05, 0.008), (0.055, 0.06, 0.006), (0.055, 0.085, 0.006), (0, 0.085)], 20, fillet_segs=1, axis=(sx, 0, 0), loc=(X - sx * 0.004, 0, tz), mat='metal_dark'))
        S.append(bolt_circle(0.07, 6, r=0.010, axis=(sx, 0, 0), loc=(X + sx * 0.045, 0, tz)))
        S.append(xform(strip_light(0.26, 0.036, 0.014), spin=90, axis=(0, -1, 0), loc=(sx * (g + 0.085), -0.125 - th + 0.004, tz - 0.15 - 0.27)))
        S.append(bolts([(sx * (g + 0.04), -0.125 - th, tz - 0.235), (sx * (g + 0.13), -0.125 - th, tz - 0.235), (sx * (g + 0.045), -0.125 - th, tz + 0.12), (sx * (g + 0.13), -0.125 - th, tz + 0.12)], r=0.010,
                       normal=(0, -1, 0)))
        # power leads: pack -> trunnion hub
        S.append(pipe([(sx * 0.16, 0.36, zb + 0.10), (sx * 0.42, 0.40, zb + 0.16), (sx * (g + 0.25), 0.24, tz - 0.36), (sx * (g + 0.26), 0.08, tz - 0.10), (sx * (g + 0.235), 0, tz)], 0.024, segs=8, curve=True, samples=5,
                      mat='rubber'))
        S.append(cylinder(0.034, 0.05, segs=12, bevel=0.005, bevel_segs=1, axis=(1, 0, 0), loc=(sx * (g + 0.255), 0, tz), mat='copper'))
        # elevation ram between shoulder and gimbal arm
        S.append(box((0.06, 0.07, 0.07), bevel=0.008, segs=1, loc=(sx * (g + 0.06), 0.15, zb + 0.44), mat='metal_dark'))
        if h > 0.3:                                      # Mk III horn emitters
            S.append(xform(strip_light(0.22, 0.034, 0.014), spin=90, axis=(0, -1, 0), loc=(sx * (g + 0.105), -0.125 - th + 0.004, tz + 0.34)))
    # rear power pack slung behind the yoke
    core = tapered_box((0.44, 0.30, 0.30), top=(0.86, 0.80), shift=(0, -0.02), loc=(0, 0.27, zb + 0.03), mat='hull_secondary')
    pp = face_plates(core, inset=0.02, thickness=th, chamfer=0.008, cut=0.03, min_area=0.01, select=lambda cc, nn, ar: nn.y > -0.9 and nn.z > -0.5)
    bevel_edges(core, 0.012, 2)
    S += [core, pp]
    S.append(heat_sink((0.26, 0.17, 0.06), fins=7, loc=(0, 0.25, zb + 0.175 + th)))
    S.append(vent((0.26, 0.15), slats=4, depth=0.03, axis=(0, 1, 0.10), loc=(0, 0.405 + th, zb + 0.03)))
    S.append(armor_plate(cut_rect_points(0.22, 0.10, 0.025), 0.01, 0.004, axis=(0, -1, 0), loc=(0, -0.125 - th + 0.002, zb + 0.11), mat='hull_accent'))
    return S, (0, 0.47, zb + 0.05)


# =============================================================================================
# lens stack (pitch) - built along +Z (= forward), then aimed at -Y
# =============================================================================================

def lens_cell(r, w=0.066, glow=True):
    """Lens in its cell, centred on the origin, optical axis +Z: (cell parts, rim glow)."""
    P = [lathe([(r - 0.012, -w / 2, 0.005), (r + 0.036, -w / 2, 0.010), (r + 0.036, w / 2, 0.010), (r + 0.010, w / 2, 0.004), (r - 0.012, w * 0.15)], 28, closed=True, fillet_segs=1, mat='metal_dark')]
    gl = [(0, -0.05 * r / 0.3), (r * 0.5, -0.036 * r / 0.3), (r * 0.85, -0.014 * r / 0.3), (r - 0.004, 0), (r * 0.85, 0.018 * r / 0.3), (r * 0.5, 0.05 * r / 0.3), (0, 0.066 * r / 0.3)]
    P.append(lathe(gl, 28, smooth=180, mat='glass'))
    rim = tube(r + 0.004, r - 0.020, 0.014, segs=28, loc=(0, 0, w * 0.32), mat='emissive_primary')
    return P, rim


def build_stack(mk, c):
    n, L, th = c['lenses'], c['tip'], c['th']
    S, GC, GL, SP, AN = [], [], [], [], []
    # ---- emitter housing behind the gimbal
    S.append(lathe([(0, -0.80), (0.085, -0.80, 0.008), (0.085, -0.75), (0.15, -0.735, 0.010), (0.15, -0.60, 0.008), (0.20, -0.585, 0.012), (0.205, -0.205), (0.185, -0.20), (0.185, -0.165), (0.205, -0.16),
                    (0.235, -0.13, 0.010), (0.235, -0.05, 0.010), (0.12, -0.03), (0, -0.03)], 28, fillet_segs=1, mat='hull_secondary'))
    GC.append(tube(0.200, 0.180, 0.030, segs=32, loc=(0, 0, -0.1825), mat='emissive_primary'))
    for a in (90, 210, 330):
        S.append(arc_plate(0.203, th, a - 50, a + 50, 0.32, z=-0.55, bevel=0.009, segs=8))
        S.append(arc_plate(0.203 + th - 0.002, 0.006, a - 26, a + 26, 0.045, z=-0.50, bevel=0, mat='hull_accent'))
        S.append(bolts([pol(0.203 + th, a + d, z) for d in (-40, 40) for z in (-0.51, -0.27)], r=0.010, normal=pol(1, a)))
    S.append(lathe([(0.15, -0.735)] + [q for k in range(4) for q in ((0.15, -0.725 + k * 0.032), (0.195, -0.721 + k * 0.032), (0.195, -0.711 + k * 0.032), (0.15, -0.707 + k * 0.032))] + [(0.15, -0.60)], 20, cap=False,
                   mat='metal_bare'))
    # ---- gimbal hoop with trunnions
    ri, ro = 0.325, 0.405
    S.append(lathe([(ri, -0.075, 0.010), (ro, -0.075, 0.014), (ro, -0.022), (ro - 0.012, -0.018), (ro - 0.012, 0.018), (ro, 0.022), (ro, 0.075, 0.014), (ri, 0.075, 0.010)], 40, closed=True, fillet_segs=1, mat='hull_primary'))
    for a in (0, 180):
        S.append(cylinder(0.055, segs=16, between=(pol(ro - 0.03, a), pol(GAP + 0.08, a)), mat='metal_bare'))
        S.append(box((0.045, 0.16, 0.17), bevel=0.012, loc=pol(ro + 0.012, a), rot=(0, 0, a), mat='metal_dark'))
    for a in (45, 135, 225, 315):
        S.append(xform(join([box((0.05, 0.10, 0.17), bevel=0.012, mat='hull_accent'), bolts([(0.025, s * 0.03, 0) for s in (-1, 1)], r=0.010, normal=(1, 0, 0))]), rot=(0, 0, a), loc=pol(ro - 0.006, a)))
    for a in (90, 210, 330):                             # spider from the housing out to the hoop
        S.append(loft([[(0.15, -0.024, -0.13), (0.15, 0.024, -0.13), (0.15, 0.024, -0.05), (0.15, -0.024, -0.05)], [(ri + 0.01, -0.02, -0.05), (ri + 0.01, 0.02, -0.05), (ri + 0.01, 0.02, 0.05), (ri + 0.01, -0.02, 0.05)]],
                      mat='metal_dark'))
        xform(S[-1], rot=(0, 0, a))
    # ---- converging rails
    s0, s1, r0, r1 = 0.05, L - 0.20, 0.365, 0.135
    rr = lambda s: r0 + (r1 - r0) * (s - s0) / (s1 - s0)
    for a in (90, 210, 330):
        def sec(s, w, lo, hi):
            q = rr(s)
            return [(q + lo, -w, s), (q + hi, -w, s), (q + hi, w, s), (q + lo, w, s)]
        beam = loft([sec(s0, 0.030, -0.03, 0.035), sec(s1, 0.018, -0.02, 0.020)], mat='metal_dark')
        bevel_edges(beam, 0.006, 1)
        k0, k1 = s0 + 0.06, s1 - 0.10
        cov = loft([sec(k0, 0.040, 0.026, 0.058), sec(k1, 0.024, 0.014, 0.040)], mat='hull_primary')
        bevel_edges(cov, 0.008, 1)
        m = join([beam, cov, bolts([(rr(s) + 0.056 - 0.018 * (s - k0) / (k1 - k0), 0, s) for s in (k0 + 0.05, (k0 + k1) / 2, k1 - 0.05)], r=0.010, normal=(1, 0, 0.2))])
        S.append(xform(m, rot=(0, 0, a)))
    # ---- lens cells
    ss = [0.02 + (s1 - 0.06 - 0.02) * i / (n - 1) for i in range(n)]
    foc = n // 2
    for i, s in enumerate(ss):
        r = (ri - 0.02) if i == 0 else rr(s) - 0.066
        P, rim = lens_cell(r, 0.066 if i else 0.08)
        lst = AN if i == foc else S
        lst += [xform(p, loc=(0, 0, s)) for p in P]
        (AN if i == foc else GL).append(xform(rim, loc=(0, 0, s)))
        if i:                                            # shoes that ride on the rails
            for a in (90, 210, 330):
                lst.append(box((0.05, 0.085, 0.05), bevel=0.008, segs=1, loc=pol(rr(s) - 0.028, a, s), rot=(0, 0, a), mat='metal_bare'))
    # beam core along the optical axis
    GC.append(cylinder(0.017, segs=10, between=((0, 0, -0.04), (0, 0, s1 + 0.02)), mat='emissive_primary'))
    # ---- tip
    S.append(lathe([(0.052, s1 - 0.05, 0.006), (0.155, s1 - 0.05, 0.010), (0.155, s1 + 0.03, 0.012), (0.105, s1 + 0.07, 0.008), (0.085, L - 0.03, 0.006), (0.085, L, 0.006), (0.052, L, 0.004)], 20, closed=True, fillet_segs=1,
                   mat='metal_dark'))
    S.append(tube(0.120, 0.09, 0.03, segs=24, loc=(0, 0, s1 + 0.072), mat='metal_bare'))
    GL.append(tube(0.098, 0.080, 0.024, segs=24, loc=(0, 0, L - 0.055), mat='emissive_primary'))
    GL.append(cylinder(0.050, 0.012, segs=16, loc=(0, 0, L - 0.045), mat='emissive_primary'))
    for k in range(c['prongs']):                         # focusing prongs
        a = 30 + 360 / c['prongs'] * k
        l = 0.20 if mk == 2 else 0.27
        pr = extrude_polygon([(0.135, s1 - 0.03), (0.175, s1 - 0.03), (0.215, s1 + 0.07), (0.185, L - 0.02), (0.105, L + l - 0.18), (0.095, L + l - 0.18), (0.140, L - 0.03), (0.160, s1 + 0.07)], 0.036, plane='XZ', bevel=0.005, segs=1,
                             mat='hull_accent')
        S.append(xform(pr, rot=(0, 0, a)))
        GL.append(xform(box((0.012, 0.018, 0.09), loc=(0.1935, 0, L - 0.045), rot=(0, -18, 0), mat='emissive_primary'), rot=(0, 0, a)))
    # ---- spinning magnet rings
    def magnet_ring(s, r, pods):
        P = [lathe([(r, -0.022, 0.006), (r + 0.045, -0.022, 0.008), (r + 0.045, 0.022, 0.008), (r, 0.022, 0.006)], 36, closed=True, fillet_segs=1, mat='metal_bare')]
        b = join([box((0.085, 0.12, 0.10), bevel=0.012, segs=1, loc=(r + 0.03, 0, 0), mat='hull_accent'), box((0.095, 0.035, 0.112), loc=(r + 0.03, 0, 0), mat='copper')])
        P.append(radial_array(b, pods))
        return [xform(p, loc=(0, 0, s)) for p in P]
    j = 1 if mk == 3 else 0                              # Mk III: far enough forward to clear the fork at any pitch
    sg = (ss[j] + ss[j + 1]) / 2 + (0.0 if j else 0.03)
    SP.append((magnet_ring(sg, rr(sg) + 0.068, 4 if mk == 1 else 6), sg, 2.2))
    if mk == 3:
        sg = (ss[2] + ss[3]) / 2 + 0.01
        SP.append((magnet_ring(sg, rr(sg) + 0.066, 4), sg, -3.2))
    # rear coupler
    S.append(cylinder(0.055, 0.06, segs=14, bevel=0.008, bevel_segs=1, loc=(0, 0, -0.82), mat='copper'))
    return S, GC, GL, SP, AN, ss[foc]


# =============================================================================================

def build(mk):
    c = CFG[mk]
    tz = c['tz']
    r = root(f'tower_lance_mk{mk}')
    S, (zc0, pitch_, yz) = build_base(mk, c)
    base = clean(join(S))
    gc, gw = extract_material(base, 'emissive_primary'), extract_material(base, 'emissive_secondary')
    part('base', base, parent=r)
    part('glow_caps', gc, parent=r, origin=(0, 0, zc0))
    if gw is not None:
        part('glow_warn', gw, parent=r, origin=(0, 0, 0.3))
    if c['halo']:                                        # orbiting halo: thin hoop with collector vanes
        zh, rh = zc0 + pitch_ * (c['caps'] - 1) * 0.5, c['halo']
        H = [lathe([(rh - 0.035, -0.018, 0.005), (rh, -0.026, 0.008), (rh, 0.026, 0.008), (rh - 0.035, 0.018, 0.005)], 48, closed=True, fillet_segs=1, mat='hull_primary')]
        v = join([extrude_polygon([(rh - 0.05, -0.05), (rh + 0.03, -0.10 - 0.03 * mk), (rh + 0.055, -0.04), (rh + 0.055, 0.04), (rh + 0.03, 0.10 + 0.03 * mk), (rh - 0.05, 0.05)], 0.05, plane='XZ', bevel=0.008, segs=1, mat='hull_accent'),
                  box((0.05, 0.075, 0.07), bevel=0.008, segs=1, loc=(rh - 0.02, 0, 0), mat='metal_dark')])
        H.append(radial_array(v, 3 if mk == 2 else 6))
        for a in (0, 120, 240):                          # slip-ring spokes down to the bus
            H.append(cylinder(0.011, segs=6, between=(pol(c['cap_r'] * 0.86 + 0.012, a + 60), pol(rh - 0.03, a + 60)), mat='metal_bare'))
        part('spin_halo', [xform(h, loc=(0, 0, zh)) for h in H], parent=r, origin=(0, 0, zh), props={'axis': 'Z', 'speed': 0.6 + 0.2 * mk})

    # fork and lens stack are modelled at Mk I size and scaled about the trunnion
    k, piv = c['k'], (0, 0, tz)
    hs = lambda s: (0, -s * k, tz)                       # a point on the optical axis, s metres ahead of the trunnion
    S, vent_p = build_fork(mk, c, tz - 1.06)
    fork = xform(join(S), scale=k, pivot=piv)
    vent_p = tuple(q + (p - q) * k for p, q in zip(vent_p, piv))
    gf = extract_material(fork, 'emissive_primary')
    yaw = part('yaw', fork, parent=r, origin=(0, 0, yz))
    part('glow_fork', gf, parent=yaw, origin=(0, -0.12, tz - 0.4))
    empty('fx_vent', vent_p, parent=yaw)

    S, GC, GL, SP, AN, sf = build_stack(mk, c)
    aim = dict(axis=(0, -1, 0), loc=(0, 0, tz), scale=k)
    for lst in (S, GC, GL, AN):
        xform(lst, **aim)
    pitch = part('pitch', clean(join(S)), parent=yaw, origin=(0, 0, tz))
    part('glow_core', GC, parent=pitch, origin=(0, 0, tz))
    part('glow_lens', GL, parent=pitch, origin=hs(c['tip'] * 0.5))
    foc = join(AN)
    rim = extract_material(foc, 'emissive_primary')
    an = part('anim_focus', foc, parent=pitch, origin=hs(sf), props={'motion': 'slide', 'axis': 'Y', 'dist': round(-0.09 * k, 3)})
    part('glow_focus', rim, parent=an, origin=hs(sf))
    for i, (objs, s, sp) in enumerate(SP):
        xform(objs, **aim)
        part('spin_gimbal' if i == 0 else f'spin_gimbal{i + 1}', objs, parent=pitch, origin=hs(s), props={'axis': 'Y', 'speed': sp})
    empty('muzzle1', hs(c['tip']), parent=pitch)
    empty('fx_main', hs(c['tip']), parent=pitch)
    empty('fx_charge', hs(0.12), parent=pitch)
    return r


if __name__ == '__main__':
    for mk in (1, 2, 3):
        name = f'tower_lance_mk{mk}'
        if not wants(name):
            continue
        reset_scene(seed=mk)
        signature(0xd8326e, 0xff3f86)                   # Lance red-magenta (preview tint only)
        finish(build(mk), name, kind='tower', focus=(0.0, -0.45, CFG[mk]['tz'] - 0.05), zoom=2.6)
