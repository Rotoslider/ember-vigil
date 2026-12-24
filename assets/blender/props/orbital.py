"""Orbital-biome props -> public/models/prop_orbital_*.glb

    .tools/blender/blender -b --python assets/blender/props/orbital.py -- --only solar

How src/world/terrain/orbital.ts places them (it fixes the origins used here):
  solar         mast along Blender Y, cells face +Z, origin on the mast axis; the station spine passes 1.5 m below
  hull_module   axis along X, origin at the centre, a truss runs parallel 5 m to one side (either one) -> trunnion arms
  boom          stands on z = 0 and is flipped to hang below a truss; the spigot reaches 1 m past the origin into it
  clamp         origin 1.2 m outside / 2.4 m below the deck edge at scale 0.8, faces -Y (outwards), top stays under the deck
  asteroid      tumbles about its origin -> centred; evSpace = object keeps the rock texture stuck to it
"""
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _props_orbital_kit import *  # noqa: E402,F401,F403
from mathutils import Matrix, Vector, noise  # noqa: E402


# =============================================================================================
# solar array
# =============================================================================================

def build_solar(name):
    """Two accordion-folded wings (14 m wide blankets either side of a lattice mast) on a powered rotary joint."""
    r = root(name)
    B = Batch()
    Y0, N, D = 3.35, 9, 1.86                             # first fold, panels per blanket, panel depth
    X0, X1 = 0.62, 7.0
    for sy in (-1, 1):
        for sx in (-1, 1):
            for k in range(N):
                yc = Y0 + (k + 0.5) * D
                tilt = math.radians(5.5 if k % 2 else -5.5)
                cx = sx * (X0 + X1) / 2
                w, d = X1 - X0, D - 0.10
                cz = 0.0
                c, s = math.cos(tilt), math.sin(tilt)
                surf = flat_surf((cx, sy * yc, cz), (1, 0, 0), (0, c, s))
                m = Matrix.Rotation(tilt, 3, 'X')
                B.box((cx, sy * yc, cz), (w, d, 0.07), 'hull_secondary', m)
                for i in range(4):                       # cell coupons with a clear frame around each
                    u0 = -w / 2 + 0.10 + i * (w - 0.12) / 4
                    B.plate(surf, u0, u0 + (w - 0.12) / 4 - 0.08, -d / 2 + 0.10, d / 2 - 0.10, 0.052, base=0.03, mat='solar_cell')
                # bright edge stiffeners, copper bus on the shadow side
                for e in (-1, 1):
                    B.plate(surf, -w / 2, w / 2, e * (d / 2 - 0.035) - 0.035, e * (d / 2 - 0.035) + 0.035, 0.075, base=0.03, mat='metal_bare')
                under = flat_surf((cx, sy * yc, cz), (1, 0, 0), (0, -c, -s))
                B.plate(under, -w / 2 + 0.2, w / 2 - 0.2, -0.06, 0.06, 0.06, base=0.03, mat='copper')
                if k:                                    # fold hinges
                    zf = -math.sin(math.radians(5.5)) * d / 2 * (1 if k % 2 else -1)
                    for hx in (0.12, 0.5, 0.88):
                        x = sx * (X0 + (X1 - X0) * hx)
                        B.strut((x - 0.16, sy * (Y0 + k * D), zf), (x + 0.16, sy * (Y0 + k * D), zf), 0.065, 6, 'metal_dark', cap=True)
        # deployable lattice mast between the blankets
        L0, L1, h = 2.1, Y0 + N * D + 0.25, 0.34
        zc = -0.32
        cor = [(-h, zc - h), (h, zc - h), (h, zc + h), (-h, zc + h)]
        nb = 12
        for x, z in cor:
            B.strut((x, sy * L0, z), (x, sy * L1, z), 0.05, 5, 'metal_bare')
        for k in range(nb + 1):
            y = sy * (L0 + (L1 - L0) * k / nb)
            for i in range(4):
                a, b = cor[i], cor[(i + 1) % 4]
                B.strut((a[0], y, a[1]), (b[0], y, b[1]), 0.036, 4, 'metal_dark')
                if k < nb and i in (0, 2, 1):
                    y2 = sy * (L0 + (L1 - L0) * (k + 1) / nb)
                    p, q = (a, b) if k % 2 else (b, a)
                    B.strut((p[0], y, p[1]), (q[0], y2, q[1]), 0.022, 4, 'metal_bare')
    S = [B.object('wings')]
    for sy in (-1, 1):
        # blanket containment box inboard, tension bar outboard
        for sx in (-1, 1):
            cx = sx * (X0 + X1) / 2
            S.append(box((X1 - X0 + 0.1, 0.42, 0.40), bevel=0.05, segs=1, loc=(cx, sy * (Y0 - 0.26), 0), mat='hull_primary'))
            for u in (-1, 1):
                S.append(box((0.5, 0.46, 0.44), bevel=0.05, segs=1, loc=(cx + u * 2.1, sy * (Y0 - 0.26), 0), mat='hull_secondary'))
            S.append(box((1.6, 0.06, 0.10), loc=(cx, sy * (Y0 - 0.26), 0.205), mat='light_strip'))
        ye = Y0 + N * D + 0.10
        S.append(box((2 * X1 + 0.1, 0.20, 0.22), bevel=0.04, segs=1, loc=(0, sy * ye, 0), mat='hull_primary'))
        for sx in (-1, 1):
            S.append(box((0.9, 0.24, 0.26), bevel=0.04, segs=1, loc=(sx * (X1 - 0.42), sy * ye, 0), mat='hazard'))
            S.append(beacon(0.11, 0.2, loc=(sx * (X1 - 0.42), sy * ye, 0.125)))
        S.append(box((1.5, 0.34, 0.95), bevel=0.05, segs=1, loc=(0, sy * ye, -0.28), mat='hull_secondary'))
        # mast canister + knee braces out to the containment boxes
        S.append(tapered_box((1.35, 1.25, 1.35), top=(0.86, 0.86), bevel=0.05, segs=1, loc=(0, sy * 1.45, -0.32), axis=(0, sy, 0), mat='hull_primary'))
        S.append(box((1.42, 0.22, 1.42), bevel=0.04, segs=1, loc=(0, sy * 1.72, -0.32), mat='hull_accent'))
        for sx in (-1, 1):
            S.append(cylinder(0.075, segs=8, between=(((sx * 0.5), sy * 1.9, -0.3), (sx * 4.6, sy * (Y0 - 0.32), -0.12)), mat='metal_bare'))
            S.append(cylinder(0.055, segs=8, between=(((sx * 0.5), sy * 1.3, -0.1), (sx * 2.3, sy * (Y0 - 0.32), -0.12)), mat='metal_dark'))
    # rotary joint: bull gear, gold-foil electronics bay, drive motors, pedestal down onto the spine
    S.append(lathe([(0, -0.95), (0.80, -0.95), (0.80, -0.72, .04), (1.02, -0.66, .04), (1.02, 0.66, .04), (0.80, 0.72, .04), (0.80, 0.95), (0, 0.95)], 28, fillet_segs=1,
                   axis=(0, 1, 0), loc=(0, 0, -0.1), mat='metal_dark'))
    S.append(gear_ring(1.13, teeth=22, depth=0.08, height=0.22, width=0.20, axis=(0, 1, 0), loc=(0, 0.36, -0.1), mat='metal_bare'))
    Q = Batch()
    f = lambda u, v, h: ((1.03 + h) * math.sin(math.radians(v)), u, (1.03 + h) * math.cos(math.radians(v)) - 0.1)
    Q.quilt(f, -0.62, 0.16, 105, -105, 4, 14, 0.045, mat='copper')
    S.append(Q.object(smooth=0))
    S.append(tapered_box((2.0, 1.7, 0.75), top=(0.7, 0.8), bevel=0.05, segs=1, loc=(0, 0, -1.02), mat='hull_secondary'))
    S.append(box((2.5, 2.1, 0.22), bevel=0.04, segs=1, loc=(0, 0, -1.42), mat='metal_dark'))
    for sx in (-1, 1):
        S.append(cylinder(0.24, 0.8, segs=14, bevel=0.03, bevel_segs=1, axis=(0, 1, 0), loc=(sx * 1.02, 0.1, -0.82), mat='metal_bare'))
        for sy in (-1, 1):
            S.append(bolt(0.07, 0.05, loc=(sx * 1.1, sy * 0.9, -1.31)))
    S.append(beacon(0.14, 0.24, loc=(0, 0.5, 0.90), lens_mat='light_strip'))
    part('array', S, parent=r)
    return r


# =============================================================================================
# hull modules
# =============================================================================================

def shell(B, R, xs, style, ch=0.035, t=0.075, gap=0.045):
    """Micrometeoroid shield: rows of curved panels. ``style(bay, sector)`` -> material, 'quilt:<mat>', or None."""
    surf = tube_surf(R)
    n, Q = 10, Batch()
    for i in range(len(xs) - 1):
        for k in range(n):
            m = style(i, k)
            if not m:
                continue
            a0, a1 = -18 + k * 36, 18 + k * 36
            g = math.degrees(gap / R)
            if m.startswith('quilt:'):
                Q.quilt(surf, xs[i] + gap, xs[i + 1] - gap, a0 + g, a1 - g, max(3, round((xs[i + 1] - xs[i]) / 0.34)), 4, 0.034, mat=m[6:])
            elif (i * 3 + k * 7) % 4 == 1 and k and xs[i + 1] - xs[i] > 1.5:    # access-panel split
                xm = xs[i] + (xs[i + 1] - xs[i]) * (0.36 if k % 2 else 0.64)
                for p, q in ((xs[i] + gap, xm - 0.02), (xm + 0.02, xs[i + 1] - gap)):
                    B.plate(surf, p, q, a0 + g, a1 - g, t, ch, math.degrees(ch / R), ch, 1, 4, mat=m)
            else:
                B.plate(surf, xs[i] + gap, xs[i + 1] - gap, a0 + g, a1 - g, t, ch, math.degrees(ch / R), ch, 1, 4, mat=m)

    return Q.object('foil', 0)


def pressure_hull(R, xs, x_end, r_end, rib=0.12):
    """Dark pressure vessel with end cones and bright ring frames between the shield bays."""
    a, b = xs[0], xs[-1]
    prof = [(r_end * 0.9, -x_end), (r_end, -x_end + 0.05), (R * 0.93, a - 0.28, 0.1), (R, a - 0.05, 0.05), (R, (a * 2 + b) / 3), (R, (a + b * 2) / 3),
            (R, b + 0.05, 0.05), (R * 0.93, b + 0.28, 0.1), (r_end, x_end - 0.05), (r_end * 0.9, x_end)]
    P = [lathe(prof, 40, fillet_segs=1, cap=False, axis=(1, 0, 0), mat='hull_secondary')]
    for x in xs:
        P.append(lathe([(R - 0.02, -0.075), (R + rib, -0.05), (R + rib, 0.05), (R - 0.02, 0.075)], 40, cap=False, axis=(1, 0, 0), loc=(x, 0, 0), mat='metal_bare'))
    return P


def cone_panels(B, R, r_end, x0, x1, n=8, mat='hull_primary', skip=()):
    """Shield panels on the conical end cap from (x0, R) to (x1, r_end)."""
    L = math.hypot(x1 - x0, r_end - R)
    s = 1 if x1 > x0 else -1

    def f(u, v, h):
        q = u / L
        rr = R + (r_end - R) * q + h * abs(x1 - x0) / L
        a = math.radians(v)
        return (x0 + (x1 - x0) * q + s * h * (R - r_end) / L, rr * math.sin(a), rr * math.cos(a))
    for k in range(n):
        if k in skip:
            continue
        w = 360 / n
        v0, v1 = k * w - w / 2 + 1.4, k * w + w / 2 - 1.4
        if s < 0:
            v0, v1 = v1, v0
        B.plate(f, 0.06, L - 0.05, v0, v1, 0.07, 0.03, 1.0 * (1 if s > 0 else -1), 0.03, 1, 3, mat=mat)


def trunnion(R, x=0.0, z=-0.35, reach=4.72):
    """A-frame arms to both sides ending in a longeron latch: this is what holds the module to the station truss."""
    P, B = [], Batch()
    for sy in (-1, 1):
        end = (x, sy * (reach - 0.25), z)
        for sx in (-1, 1):
            P.append(cylinder(0.10, segs=10, between=((x + sx * 1.55, sy * (R - 0.05), z), (x + sx * 0.32, end[1], z)), mat='metal_bare'))
            B.strut((x + sx * 1.0, sy * (R - 0.12), z - 1.0), (x + sx * 0.3, end[1], z - 0.1), 0.055, 6, 'metal_dark')
            P.append(box((0.42, 0.24, 0.42), bevel=0.04, segs=1, loc=(x + sx * 1.55, sy * (R + 0.02), z), mat='metal_dark'))
        B.strut((x - 0.85, sy * (R + (reach - R) * .47), z), (x + 0.85, sy * (R + (reach - R) * .47), z), 0.05, 6, 'metal_dark')
        P.append(box((1.5, 0.34, 0.50), bevel=0.05, segs=1, loc=end, mat='hull_secondary'))
        for sx in (-1, 1):
            P.append(box((0.24, 0.50, 0.62), bevel=0.04, segs=1, loc=(x + sx * 0.55, sy * (reach - 0.16), z), mat='hazard'))
    P.append(B.object())
    return P


def radiator(x, a, length, width, R, mat_face='hull_primary', panels=3):
    """Deployed heat-rejection wing standing on the hull at angle ``a``: hinge truss, folding panels, coolant lines."""
    B = Batch()
    n = Vector(radial(1, a))
    base = Vector((x, 0, 0)) + n * (R + 0.02)
    side = Vector((1, 0, 0))
    d = length / panels
    for face in (1, -1):
        surf = flat_surf(base, side * face, n)
        for k in range(panels):
            v0 = 0.42 + k * d
            B.plate(surf, -width / 2, width / 2, v0, v0 + d - 0.07, 0.05, 0.03, 0.03, 0.03, base=0.0, mat=mat_face)
            for i in range(5):
                u = -width / 2 + width * (i + 0.5) / 5
                B.plate(surf, u - 0.045, u + 0.045, v0 + 0.10, v0 + d - 0.17, 0.068, base=0.04, mat='metal_bare')
    nn = side.cross(n)
    for u in (-width * 0.36, width * 0.36):
        B.strut(base + side * u - n * 0.1, base + side * u + n * 0.5, 0.07, 8, 'metal_dark')
        for k in range(1, panels):
            p = base + side * u + n * (0.385 + k * d)
            B.strut(p - side * 0.2, p + side * 0.2, 0.075, 6, 'metal_dark', cap=True)
        for s in (-1, 1):
            B.strut(base + side * u + nn * 0.5 * s - n * 0.05, base + side * u + n * 0.42, 0.035, 5, 'metal_bare')
    P = [B.object(), box((width + 0.1, 0.16, 0.14), bevel=0.03, segs=1, loc=base + n * 0.36, axis=n, mat='metal_dark')]
    return P


def build_module_a(name):
    """Laboratory: long can, five shield bays, observation windows on both shoulders, twin radiators, two docking ports."""
    r = root(name)
    R = 2.2
    xs = [-4.6, -2.95, -1.0, 1.0, 2.95, 4.6]
    S = pressure_hull(R, xs, 5.35, 1.22)
    B = Batch()

    def style(i, k):
        if i == 2 and k in (1, 9):
            return 'hull_secondary'                         # carries the big windows
        if i in (1, 3) and k in (2, 8, 3, 7):
            return 'quilt:copper'
        if i in (0, 4) and k == 0:
            return 'hull_accent'
        if (i, k) in ((1, 0), (2, 5), (3, 5), (0, 6), (4, 4)):
            return 'carbon'
        return 'hull_primary'
    S.append(shell(B, R, xs, style))
    cone_panels(B, R * 0.93, 1.24, 4.88, 5.28)
    cone_panels(B, R * 0.93, 1.24, -4.88, -5.28)
    S += [docking_ring(5.35, 1), docking_ring(-5.35, -1)]
    for a in (36, -36):
        S.append(window_bay(0, R + 0.06, a, 1.62, 0.80, 3))
    for x in (-3.78, 3.78):
        for a in (36, -36, 90, -90):
            S.append(porthole(x, R + 0.06, a, 0.27, lit=a != -90 or x > 0))
    S += trunnion(R, 0.0)
    for a in (52, -52):
        S += radiator(1.98 if a > 0 else -1.98, a, 2.35, 1.7, R + 0.06)
    # zenith spine: conduit tray, avionics boxes, relay dish
    top = tube_surf(R)
    for a, m, rr in ((-7, 'hull_secondary', 0.055), (0, 'copper', 0.045), (7, 'hull_secondary', 0.055)):
        B.strut(top(-4.5, a, 0.13), top(4.5, a, 0.13), rr, 6, m, cap=True)
    for x in xs[1:-1]:
        B.plate(top, x - 0.12, x + 0.12, -12, 12, 0.21, 0.02, 0.6, 0.03, nv=2, mat='metal_dark')
    for x, w, h in ((-2.0, 0.95, 0.42), (0.0, 1.15, 0.34)):
        S.append(tapered_box((w, 0.92, h), top=(0.88, 0.84), bevel=0.04, segs=1, loc=(x, 0, R + 0.06 + h / 2), mat='hull_secondary'))
        S.append(armor_plate(cut_rect_points(w * 0.74, 0.62, 0.08), 0.03, 0.012, segs=1, loc=(x, 0, R + 0.05 + h), mat='hull_primary'))
        S.append(box((w * 0.45, 0.07, 0.03), loc=(x, 0, R + 0.095 + h), mat='light_strip'))
    S.append(cylinder(0.09, 0.5, segs=10, loc=(3.7, 0, R + 0.3), mat='metal_dark'))
    S.append(xform(join([lathe([(0, 0.02), (0.35, 0.06), (0.62, 0.2), (0.64, 0.19), (0.36, 0.03), (0, -0.03)], 20, mat='hull_primary', smooth=60),
                         cylinder(0.02, 0.4, segs=6, loc=(0, 0, 0.2), mat='metal_bare'), sphere(0.06, 8, 6, loc=(0, 0, 0.42), mat='emissive_secondary')]),
                   loc=(3.7, 0, R + 0.62), rot=(25, 30, 0)))
    for a in (18, -18, 71, -71):
        for x0, x1 in ((-2.75, -1.2), (1.2, 2.75)):
            rail(B, on_hull(x0, R + 0.05, a), on_hull(x1, R + 0.05, a), radial(1, a))
    for x in (-4.6, 4.6):
        for a in (18, -18):
            S.append(beacon(0.08, 0.14, loc=on_hull(x, R + 0.11, a), axis=radial(1, a)))
    S.append(B.object('shell'))
    part('module', S, parent=r)
    return r


def cupola(x, R, r=1.05):
    """Seven-pane observation dome on the zenith."""
    P = [lathe([(r * 1.3, -0.25), (r * 1.3, 0.12, .03), (r * 1.12, 0.2, .02), (r * 1.12, 0.30, .02), (r * 0.9, 0.30)], 24, fillet_segs=1, mat='metal_dark')]
    G = Batch()
    pr = [(r * 1.02, 0.28), (r * 0.55, 0.80)]
    hexa = lambda rad, z, off=0: [(rad * math.cos(math.radians(60 * k + off)), rad * math.sin(math.radians(60 * k + off)), z) for k in range(6)]
    lo, hi = hexa(*pr[0]), hexa(*pr[1])
    G.add(lo + hi, [(k, (k + 1) % 6, 6 + (k + 1) % 6, 6 + k) for k in range(6)] + [tuple(range(6, 12))], 'screen')
    for k in range(6):
        G.strut(lo[k], hi[k], 0.065, 6, 'hull_primary')
        G.strut(hi[k], hi[(k + 1) % 6], 0.065, 6, 'hull_primary')
        G.strut(lo[k], lo[(k + 1) % 6], 0.07, 6, 'metal_dark')
    P.append(G.object('panes', 25))
    for k in range(6):                                       # open micrometeoroid shutters
        a = 60 * k + 30
        P.append(xform(extrude_polygon([(-0.46, 0), (0.46, 0), (0.27, 0.62), (-0.27, 0.62)], 0.05, bevel=0.012, segs=1, mat='hull_accent' if k % 3 == 0 else 'hull_primary'),
                       loc=(r * 1.08 * math.cos(math.radians(a)), r * 1.08 * math.sin(math.radians(a)), 0.27), rot=(28, 0, a - 90)))
    return xform(join(P), loc=(x, 0, R + 0.12))


def build_module_b(name):
    """Node / airlock: short fat can with a zenith cupola, foil-wrapped service bay, gas spheres and a crew airlock."""
    r = root(name)
    R = 2.45
    xs = [-2.9, -0.95, 0.95, 2.9]
    S = pressure_hull(R, xs, 3.75, 1.5)
    B = Batch()

    def style(i, k):
        if i == 0:
            return 'quilt:copper' if k not in (0, 5) else 'hull_secondary'
        if i == 1 and k in (2, 8):
            return 'hull_secondary'
        if i == 1 and k == 0:
            return None
        if i == 2 and k == 0:
            return 'hull_secondary'
        if i == 2 and k in (3, 7):
            return 'carbon'
        return 'hull_primary'
    S.append(shell(B, R, xs, style))
    cone_panels(B, R * 0.93, 1.52, 3.18, 3.68)
    cone_panels(B, R * 0.93, 1.52, -3.18, -3.68, mat='hull_secondary')
    S.append(docking_ring(3.75, 1, r=1.3))
    S.append(cupola(0.0, R))
    for a in (72, -72):
        S.append(window_bay(0, R + 0.06, a, 1.4, 0.72, 3))
    for a in (36, -36):
        S.append(porthole(1.92, R + 0.06, a, 0.32))
    # crew airlock on the -X end
    S.append(lathe([(1.42, 0), (1.42, 0.35, .05), (1.22, 0.5, .05), (1.22, 1.45, .08), (1.02, 1.62, .04), (0, 1.62)], 28, fillet_segs=1, axis=(-1, 0, 0), loc=(-3.65, 0, 0), mat='hull_secondary'))
    al = lambda u, v, h: (-3.65 - u, (1.22 + h) * math.sin(math.radians(v)), (1.22 + h) * math.cos(math.radians(v)))
    for k in range(6):
        B.plate(al, 0.56, 1.36, k * 60 + 27, k * 60 - 27, 0.06, 0.03, -1.4, 0.03, 1, 4, mat='hull_primary' if k % 2 else 'hull_accent')
    S.append(lathe([(0.92, 0), (0.92, 0.10, .02), (0.74, 0.13, .02), (0.70, 0.04), (0, 0.04)], 24, fillet_segs=1, axis=(-1, 0, 0), loc=(-5.26, 0, 0), mat='hazard'))
    S.append(lathe([(0, 0.13), (0.45, 0.10), (0.62, 0.03)], 20, axis=(-1, 0, 0), loc=(-5.29, 0, 0), mat='hull_primary'))
    S.append(torus(0.24, 0.035, 14, 6, axis=(-1, 0, 0), loc=(-5.46, 0, 0), mat='metal_bare'))
    S.append(torus(1.0, 0.04, 28, 6, axis=(-1, 0, 0), loc=(-5.28, 0, 0), mat='light_strip'))
    # gas spheres strapped around the airlock neck
    for a in (55, 100, -55, -100):
        p = on_hull(-3.95, 1.95, a)
        S.append(sphere(0.50, 18, 10, loc=p, mat='metal_bare' if abs(a) > 60 else 'hull_primary'))
        S.append(torus(0.505, 0.035, 18, 6, axis=(1, 0, 0), loc=p, mat='metal_dark'))
        S.append(cylinder(0.09, segs=8, between=(on_hull(-3.6, 1.8, a), p), mat='metal_dark'))
        B.strut(p, on_hull(-3.95, 1.25, a), 0.05, 6, 'copper')
    S += trunnion(R)
    # service pallet aft of the cupola: battery boxes, heat sink, antennas
    S.append(box((1.35, 1.5, 0.16), bevel=0.03, segs=1, loc=(-1.95, 0, R + 0.16), mat='metal_dark'))
    for y in (-0.42, 0.42):
        S.append(tapered_box((0.95, 0.62, 0.42), top=(0.88, 0.86), bevel=0.035, segs=1, loc=(-1.95, y, R + 0.43), mat='hull_primary'))
        S.append(box((0.5, 0.07, 0.03), loc=(-1.95, y, R + 0.645), mat='light_strip'))
    S.append(heat_sink((0.9, 1.0, 0.26), fins=7, loc=(1.95, 0, R + 0.05), mat='metal_dark'))
    for y, h in ((0.55, 1.8), (-0.55, 1.3)):
        B.strut((2.6, y, R - 0.05), (2.6, y, R + 0.22), 0.08, 8, 'metal_dark', cap=True)
        B.strut((2.6, y, R + 0.2), (2.6, y, R + h), 0.028, 5, 'metal_bare', r1=0.012)
        S.append(beacon(0.035, 0.08, loc=(2.6, y, R + h - 0.02)))
    for a in (18, -18, 54, -54, 90, -90):
        rail(B, on_hull(1.2, R + 0.05, a), on_hull(2.7, R + 0.05, a), radial(1, a))
    for a in (45, 0, -45):
        q = lambda x: (x, 1.28 * math.sin(math.radians(a)), 1.28 * math.cos(math.radians(a)))
        rail(B, q(-4.95), q(-4.25), radial(1, a), off=0.14, mat='hazard')
    for a in (18, -18):
        S.append(beacon(0.09, 0.16, loc=on_hull(2.9, R + 0.11, a), axis=radial(1, a)))
        S.append(beacon(0.09, 0.16, loc=on_hull(-2.9, R + 0.11, a), axis=radial(1, a)))
    S.append(B.object('shell'))
    part('module', S, parent=r)
    return r


# =============================================================================================
# antenna boom
# =============================================================================================

def build_boom(name):
    """12 m comms boom: slewing base, telescoping lattice mast, phased-array cross arm, big gimballed dish."""
    r = root(name)
    S, B = [], Batch()
    S.append(lathe([(0, -1.0), (0.42, -1.0, .05), (0.42, -0.1), (0.95, -0.1, .03), (0.95, 0.12, .03), (0.78, 0.2), (0.78, 0.34, .02), (0, 0.34)], 24, fillet_segs=1, mat='metal_dark'))
    S.append(gear_ring(0.80, teeth=20, depth=0.07, height=0.14, width=0.1, loc=(0, 0, 0.27), mat='metal_bare'))
    hous = tapered_box((1.5, 1.5, 1.0), top=(0.66, 0.66), loc=(0, 0, 0.84), mat='hull_secondary')
    S.append(face_plates(hous, inset=0.07, thickness=0.045, chamfer=0.015, cut=0.09, segs=1, select=lambda c, n, f: abs(n.z) < 0.8, mat='hull_primary'))
    bevel_edges(hous, 0.04, 1)
    S.append(hous)
    S.append(bolt_circle(0.87, 10, r=0.045, h=0.04, loc=(0, 0, 0.12)))
    # telescoping triangular mast in two stages
    def lattice(z0, z1, rad, bays, lr):
        P = [(rad * math.cos(math.radians(120 * i + 90)), rad * math.sin(math.radians(120 * i + 90))) for i in range(3)]
        for x, y in P:
            B.strut((x, y, z0), (x, y, z1), lr, 6, 'metal_bare')
        for k in range(bays + 1):
            z = z0 + (z1 - z0) * k / bays
            for i in range(3):
                a, b = P[i], P[(i + 1) % 3]
                B.strut((*a, z), (*b, z), lr * 0.62, 4, 'metal_dark')
                if k < bays:
                    p, q = (a, b) if k % 2 else (b, a)
                    B.strut((*p, z), (*q, z + (z1 - z0) / bays), lr * 0.5, 4, 'metal_bare')
    lattice(1.25, 5.3, 0.56, 5, 0.062)
    lattice(4.9, 8.6, 0.40, 5, 0.05)
    for z, rr in ((1.36, 0.74), (4.95, 0.72), (5.35, 0.66), (8.55, 0.56)):
        S.append(prism(6, rr, 0.16, bevel=0.03, segs=1, spin=30, loc=(0, 0, z), mat='hull_secondary'))
    S.append(prism(6, 0.735, 0.07, spin=30, loc=(0, 0, 5.15), mat='hull_accent'))
    S.append(pipe([(0.0, -0.36, 1.3), (0.06, -0.40, 3.2), (0.0, -0.36, 4.9)], 0.055, 6, curve=True, samples=3, mat='copper'))
    S.append(pipe([(0.0, -0.27, 5.4), (0.05, -0.31, 7), (0.0, -0.27, 8.5)], 0.045, 6, curve=True, samples=3, mat='rubber'))
    # cross arm: phased-array tiles on -X, twin helical antennas on +X
    za = 6.1
    S.append(box((0.95, 0.95, 0.42), bevel=0.05, segs=1, loc=(0, 0, za), mat='hull_secondary'))
    S.append(cylinder(0.11, 5.2, segs=10, axis=(1, 0, 0), loc=(0, 0, za), mat='metal_bare'))
    for sx in (-1, 1):
        B.strut((sx * 0.35, 0, za + 1.2), (sx * 1.9, 0, za + 0.08), 0.035, 5, 'metal_dark')
        B.strut((sx * 0.45, 0, za - 0.9), (sx * 1.9, 0, za - 0.08), 0.035, 5, 'metal_dark')
        S.append(beacon(0.09, 0.17, loc=(sx * 2.6, 0, za), axis=(sx, 0, 0)))
    for sy in (-1, 1):
        fr = flat_surf((-1.95, sy * 0.13, za), (-sy, 0, 0), (0, 0, 1))
        B.plate(fr, -0.62, 0.62, -1.15, 1.15, 0.07, 0.03, 0.03, 0.03, base=-0.02, mat='carbon')
        for i in range(2):
            for j in range(4):
                B.plate(fr, -0.54 + i * 0.56, -0.54 + i * 0.56 + 0.50, -1.05 + j * 0.54, -1.05 + j * 0.54 + 0.47, 0.095, 0.02, 0.02, 0.02, base=0.06,
                        mat='ceramic')
    for z in (-0.42, 0.42):
        S.append(cylinder(0.30, 0.08, segs=16, axis=(0, -1, 0), loc=(1.95, -0.16, za + z), mat='hull_primary'))
        S.append(coil(0.15, 0.024, 5, 0.17, 4, 9, axis=(0, -1, 0), loc=(1.95, -0.2, za + z), mat='copper'))
        S.append(cylinder(0.025, 1.0, segs=6, axis=(0, -1, 0), loc=(1.95, -0.66, za + z), mat='metal_dark'))
    S.append(box((0.5, 0.22, 1.5), bevel=0.04, segs=1, loc=(1.95, 0, za), mat='hull_secondary'))
    # gimbal head
    S.append(cylinder(0.42, 0.4, segs=20, bevel=0.04, bevel_segs=1, loc=(0, 0, 8.8), mat='metal_dark'))
    for sx in (-1, 1):
        S.append(extrude_polygon([(-0.34, 8.95), (0.34, 8.95), (0.22, 9.85), (-0.22, 9.85)], 0.14, plane='YZ', center=True, bevel=0.03, segs=1, loc=(sx * 0.44, 0, 0), mat='hull_primary'))
        S.append(cylinder(0.17, 0.10, segs=14, bevel=0.02, bevel_segs=1, axis=(sx, 0, 0), loc=(sx * 0.54, 0, 9.62), mat='hull_accent'))
    # dish, built along +Z then tipped about the elevation axis
    D = [box((0.72, 0.62, 0.62), bevel=0.05, segs=1, loc=(0, 0, 0), mat='hull_secondary'),
         lathe([(0.30, 0.2), (0.44, 0.52), (0.62, 0.62), (0, 0.62)], 18, mat='metal_dark')]
    G = Batch()
    Rd = 2.45
    curve = lambda q: 0.62 + 0.95 * (q / Rd) ** 2
    dish = lambda u, v, h: (u * math.cos(math.radians(v)), u * math.sin(math.radians(v)), curve(u) + h)
    for k in range(14):
        w = 360 / 14
        G.plate(dish, 0.34, Rd, k * w + 0.9, (k + 1) * w - 0.9, 0.05, 0.02, 0.3, 0.02, 4, 2, base=0.0, mat='hull_primary')
    bk = [(0.2, 0.52)] + [(q, curve(q) - 0.02) for q in (0.7, 1.2, 1.7, 2.1)] + [(Rd + 0.04, curve(Rd) - 0.03), (Rd + 0.05, curve(Rd) + 0.07), (Rd - 0.03, curve(Rd) + 0.075)]
    D.append(lathe(bk, 42, cap=False, mat='carbon', smooth=50))
    D.append(lathe([(0.0, 0.70), (0.34, 0.70), (0.36, 0.60)], 18, mat='metal_dark'))
    D.append(lathe([(0.10, 0.6), (0.17, 1.35, .02), (0.0, 1.38)], 12, mat='metal_bare'))
    for k in range(7):                                         # back ribs + two hoops
        a = math.radians(k * 360 / 7)
        pts = [0.45, 1.1, 1.75, Rd - 0.02]
        for q0, q1 in zip(pts, pts[1:]):
            z0, z1 = curve(q0) - 0.13 + 0.03 * (q0 > 1), curve(q1) - 0.13 + 0.05 * (q1 > 2)
            G.strut((q0 * math.cos(a), q0 * math.sin(a), z0), (q1 * math.cos(a), q1 * math.sin(a), z1), 0.055, 4, 'metal_bare')
    D.append(torus(1.4, 0.05, 28, 5, loc=(0, 0, curve(1.4) - 0.12), mat='metal_bare'))
    for k in range(3):
        a = math.radians(k * 120 + 30)
        G.strut((1.5 * math.cos(a), 1.5 * math.sin(a), curve(1.5)), (0.16 * math.cos(a), 0.16 * math.sin(a), 2.55), 0.035, 5, 'metal_dark')
    D.append(lathe([(0, 2.42), (0.34, 2.56, .02), (0.34, 2.66, .02), (0.12, 2.76), (0, 2.76)], 16, fillet_segs=1, mat='hull_accent'))
    D.append(beacon(0.10, 0.2, loc=(0, 0, 2.74)))
    D.append(ring([(Rd + 0.03, curve(Rd) - 0.0), (Rd + 0.075, curve(Rd) + 0.005), (Rd + 0.075, curve(Rd) + 0.055), (Rd + 0.03, curve(Rd) + 0.06)], 42, mat='light_strip'))
    D.append(G.object('dish'))
    S.append(xform(join(D), rot=(38, 0, 0), loc=(0, 0, 9.62)))
    S.append(ram((0, -0.32, 9.0), (0, -0.62, 9.95), r=0.085))
    S.append(B.object('lattice'))
    part('boom', S, parent=r)
    return r


# =============================================================================================
# docking clamp
# =============================================================================================

def build_clamp(name):
    """Berthing claw bolted to the keel columns under the deck edge: capture ring between two hydraulic jaws."""
    r = root(name)
    S = []
    # mounting beam with U-brackets around the keel columns at x = +-2.25
    for z in (0.55, 2.25):
        S.append(box((5.0, 0.30, 0.34), bevel=0.04, segs=1, loc=(0, 1.42, z), mat='metal_dark'))
        for sx in (-1, 1):
            S.append(box((0.78, 0.34, 0.50), bevel=0.04, segs=1, loc=(sx * 2.25, 1.40, z), mat='hazard'))
            for e in (-1, 1):
                S.append(box((0.10, 0.66, 0.36), bevel=0.02, segs=1, loc=(sx * 2.25 + e * 0.27, 1.72, z), mat='metal_dark'))
            S.append(bolt_row((sx * 2.25 - 0.22, 1.23, z), (sx * 2.25 + 0.22, 1.23, z), 2, r=0.06, normal=(0, -1, 0)))
    B = Batch()
    for sx in (-1, 1):
        B.strut((sx * 2.05, 1.3, 0.62), (sx * 1.1, 0.7, 2.1), 0.07, 8, 'metal_bare')
        B.strut((sx * 2.05, 1.3, 2.2), (sx * 1.1, 0.7, 0.8), 0.07, 8, 'metal_bare')
    S.append(B.object())
    # housing
    body = extrude_polygon([(-1.55, 1.32), (-1.55, -0.35), (-1.0, -1.0), (1.0, -1.0), (1.55, -0.35), (1.55, 1.32)], 1.9, loc=(0, 0, 0.45), mat='hull_secondary')
    S.append(face_plates(body, inset=0.08, thickness=0.05, chamfer=0.018, cut=0.12, segs=1, select=lambda c, n, f: n.y < 0.5 and n.z > -0.5 and n.y > -0.9, mat='hull_primary'))
    bevel_edges(body, 0.045, 1)
    S.append(body)
    S.append(box((1.5, 0.5, 0.05), bevel=0.012, segs=1, loc=(0, 0.72, 2.42), mat='hull_accent'))
    S.append(vent((0.95, 0.55), slats=5, depth=0.07, frame=0.05, loc=(0, 0.02, 2.39), mat='metal_dark'))
    S.append(bolts([(sx * 1.25, y, 2.39) for sx in (-1, 1) for y in (-0.2, 1.05)], r=0.055))
    # capture ring + guide cone, facing -Y
    cap_ = [lathe([(1.02, -0.1), (1.02, 0.18, .03), (0.92, 0.24, .02), (0.92, 0.46, .03), (0.74, 0.46, .03), (0.60, 0.16), (0.30, 0.02), (0, 0.02)], 28, fillet_segs=1, mat='metal_dark'),
            ring([(0.90, 0.29), (0.965, 0.30), (0.965, 0.40), (0.90, 0.41)], 28, mat='light_strip'),
            lathe([(0, 0.12), (0.12, 0.10), (0.22, 0.02)], 14, mat='emissive_secondary'),
            bolt_circle(0.97, 10, r=0.045, h=0.04, loc=(0, 0, 0.18))]
    for k in range(3):
        a = 120 * k + 90
        cap_.append(xform(tapered_box((0.42, 0.10, 0.34), top=(0.55, 0.8), bevel=0.02, segs=1, mat='hull_accent'), rot=(-14, 0, 0), loc=(0, -0.80, 0.42)))
        xform(cap_[-1], rot=(0, 0, a + 90))
    S.append(xform(join(cap_), loc=(0, -1.0, 1.4), axis=(0, -1, 0)))
    # jaws: twin-plate fingers sweeping out and round, with rubber pads; pins vertical
    import_pts = [(0.0, 0.42), (0.62, 0.20), (1.02, -0.42), (1.10, -1.30), (0.78, -2.12), (0.12, -2.62), (-0.10, -2.40), (0.32, -1.86),
                  (0.52, -1.20), (0.44, -0.55), (0.16, -0.22), (-0.36, -0.30), (-0.40, 0.22)]
    for sx in (-1, 1):
        J = []
        pts = [(p[0] * sx, p[1]) for p in import_pts]
        if sx < 0:
            pts = pts[::-1]
        for z in (0.78, 1.72):
            J.append(extrude_polygon(pts, 0.30, bevel=0.035, segs=1, fillet=0.10, fillet_segs=2, loc=(0, 0, z), mat='hull_primary'))
        inner = inset_points(pts, 0.09)
        J.append(extrude_polygon(inner, 0.70, loc=(0, 0, 1.05), mat='metal_dark'))
        J.append(cylinder(0.27, 1.6, segs=16, bevel=0.03, bevel_segs=1, loc=(0, 0, 1.4), mat='metal_bare'))
        J.append(cylinder(0.36, 0.08, segs=16, bevel=0.02, bevel_segs=1, loc=(0, 0, 2.06), mat='hull_accent'))
        J.append(box((0.42, 0.16, 1.02), bevel=0.04, segs=1, loc=(0.20 * sx, -2.42, 1.4), spin=sx * 38, mat='rubber'))
        J.append(box((0.10, 0.66, 0.13), loc=(0.975 * sx, -0.86, 1.4), spin=sx * 5.2, mat='light_strip'))
        J.append(armor_plate(rect_points(0.44, 0.30), 0.03, 0.01, segs=1, loc=(0.62 * sx, -2.0, 2.01), spin=sx * 45, mat='hazard'))
        J.append(bolts([(0.78 * sx, -0.55, 2.02), (0.80 * sx, -1.15, 2.02)], r=0.055))
        J.append(beacon(0.09, 0.17, loc=(0.74 * sx, -0.85, 2.01)))
        S.append(xform(join(J), loc=(sx * 1.62, -0.55, 0)))
        S.append(box((0.62, 0.62, 1.86), bevel=0.05, segs=1, loc=(sx * 1.48, -0.28, 1.4), mat='metal_dark'))
        S.append(ram((sx * 1.72, 1.05, 1.4), (sx * 2.42, -0.62, 1.4), r=0.15))
        S.append(box((0.42, 0.42, 0.6), bevel=0.04, segs=1, loc=(sx * 1.62, 1.06, 1.4), mat='metal_dark'))
    S.append(hose([(0.7, 1.2, 0.5), (0.85, 0.6, 0.2), (0.6, -0.1, 0.26), (0.55, -0.7, 0.5)], r=0.07, pitch=0.14, segs=7, samples=4, mat='rubber'))
    S.append(cylinder(0.24, 1.7, segs=14, bevel=0.05, bevel_segs=1, axis=(1, 0, 0), loc=(0, 0.55, 0.28), mat='copper'))
    part('clamp', S, parent=r)
    return r


# =============================================================================================
# asteroids
# =============================================================================================

AST = {   # radii (m), noise strength, crater count, biggest crater (rad), planar cuts, triangles, material
    'a': dict(size=(4.35, 3.65, 3.2), rough=0.20, craters=24, big=0.62, cuts=1, tris=2200, mat='basalt', seed=11),
    'b': dict(size=(3.9, 2.1, 1.9), rough=0.22, craters=17, big=0.50, cuts=1, tris=1900, mat='rock_dark', seed=29, waist=0.30),
    'c': dict(size=(1.75, 1.45, 1.5), rough=0.24, craters=9, big=0.62, cuts=5, tris=1500, mat='basalt', seed=47),
}


def build_asteroid(name, c):
    """High-resolution sphere: lumpy noise, fracture planes, craters that overprint each other (bowl + raised rim), then decimated."""
    rnd = random.Random(c['seed'])
    r = root(name)
    o = ico(1.0, subdiv=6)
    udir = lambda: Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))).normalized()
    cr = []
    for i in range(c['craters']):                              # big ones first; best-candidate sampling spreads them all round
        cs = max(0.20, c['big'] * (1 + i) ** -0.40 * rnd.uniform(0.85, 1.15))
        n = max((udir() for _ in range(12)), key=lambda q: min([q.angle(m) - 0.8 * (s + cs) for m, s in cr], default=0))
        cr.append((n, cs))
    planes = [(udir(), rnd.uniform(0.74, 0.88)) for _ in range(c['cuts'])]
    off = Vector((c['seed'] * 3.1, c['seed'] * 1.7, 5.0))
    size = Vector(c['size'])

    def body(d):
        k = 1.0 + c['rough'] * noise.fractal(d * 1.1 + off, 0.9, 2.1, 3)
        k -= c.get('waist', 0) * math.exp(-((d.x - 0.08) / 0.30) ** 2)
        for n, h in planes:                                    # soft-min against fracture planes
            q = d.dot(n)
            if q > 0.2 and k > h / q:
                k = h / q + (k - h / q) * 0.12
        return k
    lvl = [(n, cs, body(n)) for n, cs in cr]
    ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(max(0.0, min(1.0, (x - a) / (b - a))))
    for v in o.data.vertices:
        d = v.co.normalized()
        k = body(d)
        for n, cs, k0 in lvl:
            t = math.acos(max(-1, min(1, d.dot(n)))) / cs
            if t < 1.75:                                       # bowl replaces the old surface; the rim and apron ride on it
                w = 1 - ss(0.55, 1.1, t)
                bowl = min(k0, k) + cs * (-0.40 + 0.46 * t ** 2.2) if t < 1 else k
                k = k + (bowl - k) * max(w, 0.0) + cs * 0.15 * math.exp(-((t - 1.0) / 0.17) ** 2)
        k += 0.010 * noise.fractal(d * 5.5 + off, 0.8, 2.2, 3)
        v.co = Vector((d.x * size.x, d.y * size.y, d.z * size.z)) * k
    assign(o, c['mat'])
    lo, hi = bounds(o)
    xform(o, loc=-(lo + hi) / 2)
    smooth(o, 1, 0.5)
    decimate(o, tris=c['tris'])
    clean(o)
    shade(o, 180)
    part('asteroid', o, parent=r, props={'evSpace': 'object'})
    set_props(r, {'evSpace': 'object'})
    return r


# name -> (builder, finish keywords).  The game looks modules up as prop_orbital_hull_module_*.
PROPS = {
    'prop_orbital_solar': (build_solar, dict(focus=(0, -2.2, 0), zoom=4.2)),
    'prop_orbital_hull_module_a': (build_module_a, dict(focus=(1.2, -1.2, 1.8), zoom=2.4)),
    'prop_orbital_hull_module_b': (build_module_b, dict(focus=(-0.8, -0.8, 2.4), zoom=2.4)),
    'prop_orbital_boom': (build_boom, dict(focus=(0, 0, 8.6), zoom=2.4)),
    'prop_orbital_clamp': (build_clamp, dict(focus=(0.6, -1.2, 1.4), zoom=1.9)),
}

if __name__ == '__main__':
    for name, (fn, kw) in PROPS.items():
        if wants(name):
            reset_scene(seed=7)
            finish(fn(name), name, kind='prop', ground=False, **kw)
    for v, c in AST.items():
        name = f'prop_orbital_asteroid_{v}'
        if wants(name):
            reset_scene(seed=c['seed'])
            finish(build_asteroid(name, c), name, kind='prop', ground=False, budget=(1000, 4000), zoom=1.8, focus=(0, 0, 0))
