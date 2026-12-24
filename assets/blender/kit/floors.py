"""Platform kit tiles -> public/models/kit_{floor_*,pad_build,edge_*,railing,ramp,pillar,underside,light_post}.glb

Cell = 4 x 4 m, origin at the cell centre, deck top at z = 0.  Side pieces belong to the -Y side of a cell,
corner pieces to its (+X, -Y) vertex.  Deck tiles are open underneath (the platform's deck slab closes them).
    blender -b --python assets/blender/kit/floors.py -- --only kit_pad_build
    blender -b --python assets/blender/kit/floors.py -- --only kit_assembly      # preview of all tiles together
"""
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _kit_floors_util import *  # noqa: F401,F403
import math
import bpy

SEAM = 0.014      # chamfer of every plate edge; at the cell border it is half of the seam between two cells
DECK_VIEWS = ('hero', 'plan', 'top', 'detail')
RISE = 1.5


# ------------------------------------------------------------------------------------------ deck tiles

def kit_floor_path():
    """Walk-only deck: a sunk tread lane along Y, drain channels and guide lights on both sides."""
    P = [quad(-2, -2, 2, 2, -0.055, 'plate_trim')]
    for s in (-1, 1):
        y0, y1 = (-2, 0) if s < 0 else (0, 2)
        # lane plate: a frame around a sunk grating field that carries the anti-slip lugs
        field = cut_rect(-1.04, y0 + 0.13, 1.04, y1 - 0.13, 0.12)
        P.append(plate(rect(-1.2, y0, 1.2, y1), 'plate_trim', ch=SEAM, holes=[(field, 0.014, 'grating', 0.01)]))
        for i in range(5):
            y = y0 + 1.0 + (i - 2) * 0.31
            for sx in (-1, 1):
                xo, xi = 0.9 if i in (0, 4) else 0.96, 0.12
                k = 0.05
                o = [(sx * xi, y - 0.055), (sx * (xo - k), y - 0.055), (sx * xo, y), (sx * (xo - k), y + 0.055), (sx * xi, y + 0.055), (sx * (xi + k), y)]
                P.append(lug(o, 'plate_trim', ch=0.0138, depth=0.0138))
    for sx in (-1, 1):
        # drain channel with cross slats, interrupted by the guide-light housing
        x0, x1 = sorted((sx * 1.2, sx * 1.48))
        for i in range(22):
            y = -1.92 + i * 3.84 / 21
            if abs(y) > 0.38:
                P.append(slat(x0, x1, y - 0.045, y + 0.045, -0.008, 'plate_trim'))
        P.append(plate(cut_rect(min(sx * 1.2, sx * 1.48), -0.34, max(sx * 1.2, sx * 1.48), 0.34, 0.04), 'plate_floor', ch=0.012,
                       holes=[(slot(sx * 1.34, 0, 0.44, 0.09, 90), 0.02, None, 0.012)]))
        P.append(plate(slot(sx * 1.34, 0, 0.43, 0.08, 90), 'light_strip', z=-0.012, ch=0, depth=0.01, skirt=False))
        # shoulder plates with flush bolts
        for y0, y1 in ((-2, -0.62), (-0.62, 0.62), (0.62, 2)):
            pts = [(sx * 1.6, y0 + 0.14), (sx * 1.6, y1 - 0.14)]
            h, b = countersunk(pts, 0.04)
            P += [plate(rect(min(sx * 1.48, sx * 2), y0, max(sx * 1.48, sx * 2), y1), 'plate_floor', ch=SEAM, holes=h), b]
    return P


def kit_floor_open():
    """Walk + build deck: a hexagonal tower socket set flush into four corner plates, with node lights."""
    R = 1.56                                     # outer groove: the engine lights a hex line here under a seated tower
    P = [quad(-2, -2, 2, 2, -0.045, 'metal_dark')]
    hexo = ngon(R, 6, 30)
    # corner plates: two halves of the square around the hexagon, split along x = 0 at the hex points
    for s in (-1, 1):
        side = [(0, -2), (2, -2), (2, 2), (0, 2), (0, R), hexo[0], hexo[5], (0, -R)]
        side = [(s * x, y) for x, y in side]
        h, b = countersunk([(s * 1.76, -1.76), (s * 1.76, 1.76), (s * 1.72, 0)], 0.042)
        P += [plate(side, 'plate_floor', ch=SEAM, holes=h + [(slot(s * 1.72, 0.62 * t, 0.62, 0.07, 90), 0.02, 'metal_dark', 0.01) for t in (-1, 1)]), b]
    # socket: armoured hex with a sunk service ring, six radial keyways and the coupling hub
    keys = []
    for i in range(6):
        a = i * 60
        keys.append((slot(*turn([(1.09, 0)], a)[0], 0.3, 0.1, a), 0.022, 'metal_dark', 0.01))
        P.append(plate(ngon(0.075, 6, a, turn([(1.33, 0)], a + 30)[0]), 'light_strip', z=-0.006, ch=0, skirt=False))
        keys.append((ngon(0.095, 6, a, turn([(1.33, 0)], a + 30)[0]), 0.025, None, 0.012))
    P.append(plate(ngon(R - 0.045, 6, 30), 'hull_secondary', ch=0.018, holes=keys + [(ngon(0.86, 6, 30), 0.03, 'metal_dark', 0.016)]))
    P.append(plate(ngon(0.62, 6, 30), 'plate_trim', ch=0.018, depth=0.03,
                   holes=[(ngon(0.4, 12, 15), 0.02, 'metal_dark', 0.012)]))
    P.append(plate(ngon(0.27, 6, 30), 'plate_trim', z=-0.004, ch=0.012, depth=0.02))
    for i in range(6):                           # spokes tie the hub to the socket frame
        P.append(lug(turn(rect(0.5, -0.07, 0.8, 0.07), i * 60), 'plate_trim', z=-0.004, ch=0.012, depth=0.026))
    return P


def kit_floor_plain_a():
    """Filler deck A: staggered bolted plates, one with a pressed cross rib, and a covered cable trench."""
    P = [quad(-2, -0.36, 2, -0.02, -0.06, 'metal_dark')]
    # big plate pair
    pr = [(slot(-0.7, 1.0, 1.5, 0.08, 0), 0.012, 'plate_floor', 0.012), (slot(-0.7, 0.62, 1.5, 0.08, 0), 0.012, 'plate_floor', 0.012),
          (slot(-0.7, 1.38, 1.5, 0.08, 0), 0.012, 'plate_floor', 0.012)]
    h, b = countersunk([(-1.82, 0.16), (-1.82, 1.82), (0.42, 0.16), (0.42, 1.82)])
    P += [plate(rect(-2, -0.02, 0.6, 2), 'plate_floor', ch=SEAM, holes=h + pr), b]
    h, b = countersunk([(0.78, 0.16), (1.82, 1.82)])
    P += [plate(rect(0.6, -0.02, 2, 2), 'plate_floor', ch=SEAM,
                holes=h + [(cut_rect(0.86, 0.72, 1.74, 1.5, 0.1), 0.016, 'hull_secondary', 0.012)]), b]
    P.append(plate(cut_rect(0.93, 0.79, 1.67, 1.43, 0.08), 'hull_secondary', z=-0.002, ch=0.012, depth=0.016,
                   holes=[(slot(1.3, 1.11, 0.34, 0.09, 0), 0.03, 'metal_dark', 0.01)]))
    # cable trench: two sheathed runs under three cover plates
    for y in (-0.25, -0.13):
        P.append(extrude_x([(y - 0.045, -0.06), (y - 0.032, -0.025), (y, -0.012), (y + 0.032, -0.025), (y + 0.045, -0.06)], -2, 2,
                           'metal_dark', ends=False, smooth=60, open_ends=(4,)))
    for x0, x1 in ((-2, -1.25), (-0.72, 0.3), (0.83, 2)):
        P.append(plate(rect(x0, -0.345, x1, -0.035), 'plate_trim', ch=0.012, depth=0.06))
    # lower row, seams offset from the upper row
    h, b = countersunk([(-1.82, -1.82), (-0.95, -0.54), (-0.95, -1.82), (-1.82, -0.54)])
    P += [plate(rect(-2, -2, -0.77, -0.36), 'plate_floor', ch=SEAM, holes=h), b]
    h, b = countersunk([(-0.58, -0.54), (1.82, -0.54), (-0.58, -1.82), (1.82, -1.82)])
    P += [plate(rect(-0.77, -2, 2, -0.36), 'plate_floor', ch=SEAM, holes=h), b]
    return P


def kit_floor_plain_b():
    """Filler deck B: service hatch, drain grate, plain plates."""
    P = []
    h, b = countersunk([(-1.82, -1.82), (1.82, -1.82), (-1.82, -0.2), (1.82, -0.2), (0.0, -1.82)])
    P += [plate(rect(-2, -2, 2, -0.02), 'plate_floor', ch=SEAM,
                holes=h + [(slot(0, -0.55, 2.6, 0.05, 0), 0.012, 'metal_dark', 0.008)]), b]
    # drain
    h, b = countersunk([(-1.82, 0.16), (-0.18, 1.82)])
    P += [plate(rect(-2, -0.02, 0, 2), 'plate_floor', ch=SEAM, holes=h + [(cut_rect(-1.68, 0.5, -0.32, 1.48, 0.12), 0.07, 'metal_dark', 0.02)]), b]
    for i in range(8):
        x = -1.54 + i * 0.154
        P.append(lug(rect(x - 0.035, 0.515, x + 0.035, 1.465), 'plate_trim', z=-0.012, ch=0.012, depth=0.05))
    for y in (0.83, 1.15):
        P.append(quad(-1.66, y - 0.025, -0.34, y + 0.025, -0.03, 'plate_trim'))
    # hatch: frame, two leaves with grab slots, hazard sill
    P.append(plate(rect(0, -0.02, 2, 2), 'plate_trim', ch=SEAM, holes=[(cut_rect(0.24, 0.24, 1.76, 1.76, 0.16), 0.03, 'metal_dark', 0.02)]))
    for s in (-1, 1):
        o = [(1.0 + s * 0.012, 0.27), (1.0 + s * 0.6, 0.27), (1.0 + s * 0.73, 0.4), (1.0 + s * 0.73, 1.6), (1.0 + s * 0.6, 1.73), (1.0 + s * 0.012, 1.73)]
        h, b = countersunk([(1 + s * 0.57, 0.46), (1 + s * 0.57, 1.54)], 0.036)
        P += [plate(o, 'hull_secondary', z=-0.001, ch=0.016, depth=0.03,
                    holes=h + [(slot(1 + s * 0.17, 1.0, 0.36, 0.1, 90), 0.026, 'metal_dark', 0.01)]), b]
    return P


def _oct(h, c):
    return cut_rect(-h, -h, h, h, c)


def kit_pad_build():
    """Raised 0.25 m armoured build pad: octagonal plinth, bolted armour ring, tower socket, lights on every flank."""
    T, C = 0.25, 0.36
    P = [plate(rect(-2, -2, 2, 2), 'plate_trim', ch=SEAM, skirt=False)]
    # plinth: sloped flanks as four sides + four corners, light bar recessed in each side
    lo, hi = _oct(1.88, C + 0.02), _oct(1.80, C)
    v = [(x, y, -0.005) for x, y in lo] + [(x, y, 0.06) for x, y in lo] + [(x, y, T - 0.075) for x, y in hi]
    f = [(i + k * 8, (i + 1) % 8 + k * 8, (i + 1) % 8 + k * 8 + 8, i + k * 8 + 8) for k in (0, 1) for i in range(8)]
    P.append(poly(v, f, 'metal_dark', name='plinth'))
    for k in range(4):
        S = join([plate(rect(-0.95, -0.043, 0.95, 0.043), 'plate_trim', ch=0.012, depth=0.05, holes=[(rect(-0.86, -0.022, 0.86, 0.022), 0.014, None)]),
                  plate(rect(-0.86, -0.022, 0.86, 0.022), 'light_strip', z=-0.006, ch=0, skirt=False)])
        xform(S, rot=(58, 0, 0), loc=(0, -1.885, 0.105))
        P.append(xform(S, rot=(0, 0, 90 * k)))
    # armour deck: frame plate with the socket opening, four inlaid edge bars, hazard corners, L-shaped lock grooves
    holes, bl = countersunk([(sx * x, sy * y) for sx in (-1, 1) for sy in (-1, 1) for x, y in (((1.62, 0.93),) if sx * sy > 0 else ((0.93, 1.62),))], 0.04, z=T)
    R = 1.375
    holes.append((ngon(R, 28), 0.035, 'metal_dark', 0.014))
    for k in range(4):
        bar = slot(0, -1.6, 1.36, 0.13, 0, 0.3)
        holes.append((turn(bar, 90 * k), 0.012, None))
        P.append(plate(inset_points(turn(bar, 90 * k), 0.012), 'hull_primary', z=T - 0.001, ch=0.008, depth=0.008))
        d = 1.375 * math.sqrt(2) + 0.19
        hz = turn([(d - 0.065, -0.24), (d + 0.065, -0.24 + 0.0), (d + 0.065, 0.24), (d - 0.065, 0.24)], 45 + 90 * k)
        holes.append((hz, 0.012, None))
        P.append(plate(inset_points(hz, 0.008), 'hazard', z=T - 0.001, ch=0.006, depth=0.006))
        c = turn([(1.80, 0)], 45 + 90 * k)[0]
        holes.append((ngon(0.105, 6, 0, c), 0.03, None, 0.016))
        P.append(plate(ngon(0.086, 6, 0, c), 'light_strip', z=T - 0.014, ch=0, skirt=False))
    P += [plate(_oct(1.80, C), 'hull_secondary', z=T, ch=0.03, depth=0.075, holes=holes), bl]
    # socket: turntable disc flush with the armour, keyed by latches in the ring gap
    keys = [(slot(*turn([(0.96, 0)], a)[0], 0.46, 0.15, a), 0.022, 'metal_dark') for a in range(0, 360, 60)]
    P.append(plate(ngon(R - 0.075, 28), 'plate_trim', z=T, ch=0.016, depth=0.035,
                   holes=keys + [(ngon(0.6, 16), 0.022, 'metal_dark', 0.014)]))
    P.append(plate(ngon(0.53, 16), 'plate_trim', z=T, ch=0.014, depth=0.022, holes=[(ngon(0.2, 8, 22.5), 0.03, 'metal_dark', 0.014)]))
    P.append(plate(ngon(0.13, 6), 'metal_dark', z=T - 0.006, ch=0.014, depth=0.024))
    for a in range(0, 360, 90):
        P.append(lug(turn(rect(R - 0.09, -0.12, R + 0.004, 0.12), a), 'hull_primary', z=T - 0.004, ch=0.008, depth=0.03))
    return P


# ------------------------------------------------------------------------------------------ perimeter

def _upright(o, y, tilt=0.0, x=0.0, z=0.0):
    """Stand a flush plate (modelled in XY, +Y = up) on the -Y side of the cell; ``tilt`` leans its face upwards."""
    return xform(o, rot=(90 - tilt, 0, 0), loc=(x, y, z))


def _skirt_bracket(x0, x1):
    pr = [(-2.40, 0.02), (-2.505, 0.02), (-2.545, -0.03), (-2.545, -0.12), (-2.52, -0.2), (-2.50, -0.47), (-2.40, -0.52)]
    return extrude_x(pr, x0, x1, 'metal_dark', open_ends=(6,))


def kit_edge_straight():
    """Skirt for the -Y side: walkway lip, kerb, tilted armour panels with a light channel, brackets, lower flange."""
    P = []
    # walkway lip, flush with the deck, with a gutter slot
    P.append(plate(rect(-2, -2.35, 2, -2.0), 'plate_trim', ch=SEAM, depth=0.04, skirt=False,
                   holes=[(slot(sx, -2.27, 1.66, 0.045), 0.025, 'metal_dark') for sx in (-1, 1)]))
    # kerb
    P.append(extrude_x([(-2.335, -0.03), (-2.335, 0.05), (-2.352, 0.066), (-2.478, 0.066), (-2.5, 0.044), (-2.5, -0.05)], -2, 2,
                       'plate_trim', open_ends=(5,)))
    for sx in (-1, 1):
        P.append(plate(cut_rect(sx - 0.62, -2.452, sx + 0.62, -2.378, 0.02), 'hull_primary', z=0.078, ch=0.008, depth=0.016))
    # dark substructure behind the panels
    P.append(extrude_x([(-2.36, 0.0), (-2.43, -0.03), (-2.40, -0.5), (-2.1, -0.5)], -2, 2, 'metal_dark', open_ends=(3,)))
    for sx in (-1, 1):
        h, b = countersunk([(-0.8, -0.13), (0.8, -0.13)], 0.024)
        vents = [(slot(0.44 + i * 0.13, -0.13, 0.14, 0.045, 60), 0.02, 'metal_dark') for i in range(3)] if sx > 0 else \
            [(cut_rect(-0.62, -0.17, -0.12, -0.09, 0.02), 0.012, 'metal_dark')]
        o = plate(cut_rect(-0.92, -0.2, 0.92, 0.19, (0.09, 0.09, 0.03, 0.03)), 'hull_secondary', ch=0.022, depth=0.07,
                  holes=h + vents + [(slot(0, 0.05, 1.6, 0.06), 0.02, None, 0.012)])
        L = plate(slot(0, 0.05, 1.6, 0.06), 'light_strip', z=-0.014, ch=0, skirt=False)
        P.append(_upright(join([o, b, L]), -2.49, 12, sx, -0.235))
    P += [_skirt_bracket(-0.065, 0.065), _skirt_bracket(-2, -1.935), _skirt_bracket(1.935, 2)]
    # lower flange
    P.append(extrude_x([(-2.02, -0.47), (-2.47, -0.47), (-2.5, -0.495), (-2.5, -0.545), (-2.47, -0.565), (-2.02, -0.565)], -2, 2, 'plate_trim'))
    return P


def _corner(outline, face_mid, face_dir, width):
    """Corner post under the armoured cap ``outline``; ``face_mid`` / ``face_dir`` = its diagonal face."""
    body = inset_points(outline, 0.045)
    P = [extrude_polygon(body, 0.52, loc=(0, 0, -0.5), mat='metal_dark'),
         plate(outline, 'plate_trim', z=0.1, ch=0.03, depth=0.1),
         plate(inset_points(outline, 0.075), 'hull_primary', z=0.122, ch=0.016, depth=0.03,
               holes=[(ngon(0.105, 6, 15, face_mid[1]), 0.025, 'metal_dark', 0.012)]),
         plate(ngon(0.078, 6, 15, face_mid[1]), 'light_strip', z=0.115, ch=0.01, depth=0.02),
         plate(outline, 'plate_trim', z=-0.46, ch=0.02, depth=0.08), ]
    # armour on the diagonal face with a vertical marker light
    a = math.degrees(math.atan2(face_dir[1], face_dir[0]))
    o = plate(cut_rect(-width / 2, -0.17, width / 2, 0.17, 0.03), 'hull_secondary', ch=0.014, depth=0.05,
              holes=[(slot(0, 0, 0.26, 0.07, 90), 0.02, None, 0.01)])
    L = plate(slot(0, 0, 0.26, 0.07, 90), 'light_strip', z=-0.012, ch=0, skirt=False)
    fx, fy = face_mid[0]
    P.append(xform(join([o, L]), rot=(90, 0, a + 90), loc=(fx + face_dir[0] * 0.034, fy + face_dir[1] * 0.034, -0.225)))
    return P


def kit_edge_corner_out():
    """Convex corner at the (+X, -Y) vertex: chamfered post closing the gap between two skirts."""
    a, b, c = 1.975, 2.55, 0.2
    o = [(a, -b), (b - c, -b), (b, -b + c), (b, -a), (a, -a)]
    k = 1 / math.sqrt(2)
    m = (b - c / 2 - 0.045 * k, -b + c / 2 + 0.045 * k)
    P = _corner(o, (m, (2.27, -2.27)), (k, -k), 0.2)
    for rot, loc in ((0, (2.16, -b + 0.012, -0.225)), (90, (b - 0.012, -2.16, -0.225))):
        P.append(xform(plate(cut_rect(-0.155, -0.17, 0.155, 0.17, 0.03), 'hull_secondary', ch=0.014, depth=0.04), rot=(90, 0, rot), loc=loc))
    return P


def kit_edge_corner_in():
    """Concave corner at the (+X, -Y) vertex: a knee plate bracing the two skirts that meet there."""
    a, b, e = 1.975, 2.54, 2.86
    o = [(a, -e), (b, -e), (e, -b), (e, -a), (a, -a)]
    k = 1 / math.sqrt(2)
    m = ((b + e) / 2 - 0.045 * k, -(b + e) / 2 + 0.045 * k)
    return _corner(o, (m, (2.42, -2.42)), (k, -k), 0.36)


def kit_railing():
    """Safety barrier on the lip of the -Y side: braced stanchions, handrail, cables and armoured kick panels."""
    y, P = -2.2, []
    for x in (-1.86, 0, 1.86):
        P.append(b1((0.17, 0.2, 0.035), (x, y, 0.016), 'plate_trim', 0.01))
        P.append(bolts([(x + sx * 0.055, y + 0.07, 0.032) for sx in (-1, 1)], 0.014, mat='plate_trim'))
        pr = [(y + 0.075, 0.03), (y - 0.055, 0.03), (y - 0.055, 0.42), (y - 0.035, 0.98), (y - 0.02, 1.02), (y + 0.02, 1.02), (y + 0.035, 0.98),
              (y + 0.02, 0.42)]
        P.append(extrude_x(pr, x - 0.028, x + 0.028, 'metal_dark'))
    hr = [(y + 0.045, 1.015), (y + 0.055, 1.045), (y + 0.035, 1.085), (y - 0.035, 1.085), (y - 0.055, 1.045), (y - 0.045, 1.015)]
    P.append(extrude_x(hr, -2, 2, 'plate_trim'))
    for sx in (-1, 1):
        P += [pipe([(sx * 0.02, y - 0.01, z), (sx * 1.85, y - 0.01, z)], 0.014, segs=6, caps=False, mat='plate_trim') for z in (0.86, 0.7)]
        # kick panel: visible from both sides
        for s in (-1, 1):
            o = plate(cut_rect(-0.84, 0, 0.84, 0.4, (0.03, 0.03, 0.1, 0.1)), 'hull_secondary', z=0.022, ch=0.014, depth=0.022,
                      holes=[(slot(-0.36 + i * 0.36, 0.2, 0.26, 0.075, 0), 0.02, 'metal_dark') for i in range(3)])
            P.append(xform(o, rot=(90, 0, 0 if s < 0 else 180), loc=(sx * 0.93, y - 0.008, 0.13)))
    return P


def kit_ramp():
    """4 m run, 1.5 m rise towards +Y: sunk tread deck, kerbs with light channels, armoured cheeks with braces."""
    L = math.hypot(4, RISE)
    ang = math.degrees(math.atan2(RISE, 4))
    P, h2 = [], L / 2
    # tread deck in the slope's own frame
    for k in range(2):
        y0, y1 = -h2 + k * h2, k * h2
        field = cut_rect(-1.34, y0 + 0.2, 1.34, y1 - 0.2, 0.12)
        hz = rect(-1.3, y0 + 0.05, 1.3, y0 + 0.15) if k == 0 else rect(-1.3, y1 - 0.15, 1.3, y1 - 0.05)
        P.append(plate(rect(-1.58, y0, 1.58, y1), 'plate_trim', ch=SEAM, holes=[(field, 0.014, 'grating', 0.01), (hz, 0.012, None)]))
        P.append(plate(inset_points(hz, 0.008), 'hazard', z=-0.001, ch=0.006, depth=0.006))
        for i in range(6):
            y = (y0 + y1) / 2 + (i - 2.5) * 0.265
            for sx in (-1, 1):
                xo, xi, c = 1.24, 0.1, 0.05
                P.append(lug([(sx * xi, y - c), (sx * (xo - c), y - c), (sx * xo, y), (sx * (xo - c), y + c), (sx * xi, y + c), (sx * (xi + c), y)],
                             'plate_trim', ch=0.0138, depth=0.0138))
    for sx in (-1, 1):
        # raised kerb beams with a light channel; ends cut square to the slope
        c, z = sx * 1.79, 0.1
        for k in range(2):
            y0, y1 = -h2 + 0.02 + k * (h2 - 0.01), -0.01 + k * (h2 - 0.01)
            P.append(plate(cut_rect(c - 0.2, y0, c + 0.2, y1, 0.05), 'hull_secondary', z=z, ch=0.025, depth=0.2,
                           holes=[(slot(c, (y0 + y1) / 2, 1.5, 0.09, 90), 0.02, None, 0.012)]))
            P.append(plate(slot(c, (y0 + y1) / 2, 1.5, 0.09, 90), 'light_strip', z=z - 0.014, ch=0, skirt=False))
    P = [xform(join(P), rot=(ang, 0, 0), loc=(0, 0, RISE / 2))]
    for sx in (-1, 1):
        # cheek: triangular armour with two cut-outs, web behind it, toe rail
        at = lambda y, d=0.0: (y + 2) * RISE / 4 - d
        x = sx * 1.97
        o = [(-1.45, -0.06), (2.0, -0.06), (2.0, at(2, 0.06)), (-1.6, at(-1.6, 0.13) - 0.0)]
        holes = [([(-0.35, 0.12), (0.72, 0.12), (0.72, at(0.72, 0.26)), (-0.35, at(-0.35, 0.26))], 0.05, 'metal_dark', 0.016),
                 ([(0.92, 0.12), (1.86, 0.12), (1.86, at(1.86, 0.26)), (0.92, at(0.92, 0.26))], 0.05, 'metal_dark', 0.016)]
        pl = plate(o, 'hull_secondary', ch=0.014, depth=0.06, holes=holes)
        ribs = [strut((0.95, 0.15, -0.03), (1.83, at(1.83, 0.3), -0.03), 0.07, 0.04, 'plate_trim'),
                strut((0.95, at(0.95, 0.3), -0.032), (1.83, 0.15, -0.032), 0.07, 0.036, 'plate_trim')] + \
               [strut((-0.3 + i * 0.24, 0.125, -0.03), (-0.3 + i * 0.24, at(-0.3 + i * 0.24, 0.27), -0.03), 0.05, 0.04, 'plate_trim') for i in range(5)]
        pl = join([pl] + ribs)                 # local (x, y, z) = (run, height, outwards)
        if sx > 0:
            pl = xform(pl, rot=(90, 0, 90), loc=(x, 0, 0))
        else:
            me = pl.data
            for v in me.vertices:
                v.co = (x - v.co.z, v.co.x, v.co.y)
            me.flip_normals()
        P.append(pl)
    # closed rear face under the upper deck
    P.append(poly([(-1.97, 2, -0.05), (1.97, 2, -0.05), (1.97, 2, RISE - 0.06), (-1.97, 2, RISE - 0.06)], [(1, 0, 3, 2)], 'metal_dark'))
    return P


# ------------------------------------------------------------------------------------------ supports and light post

def kit_pillar():
    """Support leg segment, z in [-1, 0]; repeats every metre."""
    P = [lathe([(0.255, -1), (0.255, -0.17), (0.36, -0.115), (0.375, -0.1, .01), (0.375, 0.0), (0.2, 0.0)], 12, cap=False, smooth=40, mat='metal_dark')]
    for a in (0, 90, 180, 270):
        P.append(arc_plate(0.25, 0.045, a + 12, a + 78, 0.68, z=-0.9, bevel=0, segs=3, mat='hull_secondary' if a % 180 else 'plate_trim'))
        # web gusset under the collar
        P.append(xform(poly([(0.24, -0.022, -0.6), (0.24, 0.022, -0.6), (0.355, -0.022, -0.11), (0.355, 0.022, -0.11), (0.29, -0.022, -0.6), (0.29, 0.022, -0.6)],
                            [(0, 4, 2), (1, 3, 5), (4, 5, 3, 2)], 'plate_trim'), rot=(0, 0, a)))
    P.append(bolt_circle(0.32, 8, r=0.024, start=22.5, loc=(0, 0, -0.13), axis=(0, 0, -1), mat='metal_dark'))
    P.append(pipe([(0.33, 0.12, -1), (0.33, 0.12, 0)], 0.035, segs=8, caps=False, mat='plate_trim'))
    P.append(b1((0.12, 0.13, 0.06), (0.32, 0.12, -0.52), 'metal_dark', 0.01))
    return P


def kit_underside():
    """Truss bay under the -Y edge, z in [-1.7, -0.5]: Warren girder with gussets, service pipes and a junction box."""
    y, t, b = -2.05, -0.62, -1.58
    P = [strut((-2, y, t), (2, y, t), 0.2, 0.16, 'metal_dark', 0.025), strut((-2, y, b), (2, y, b), 0.18, 0.14, 'metal_dark', 0.025)]
    for (x0, z0), (x1, z1) in (((-2, b), (-1, t)), ((-1, t), (0, b)), ((0, b), (1, t)), ((1, t), (2, b))):
        P.append(strut((x0, y, z0), (x1, y, z1), 0.085, 0.085, 'metal_dark', 0.015, up=(0, 1, 0)))
    for x in (-1, 1):
        P.append(strut((x, y, t), (x, y, b), 0.07, 0.07, 'metal_dark'))
        P.append(strut((x, y, b), (x, y + 1.3, t + 0.05), 0.08, 0.08, 'metal_dark'))        # knee brace back to the deck
    # gusset plates at the nodes; the bottom nodes at x = +-2 are shared with the neighbour, so each bay carries half
    def gusset(x0, x1, xc, z, up):
        h = 0.3 if up else -0.3
        o = [(x0, z - h * 0.3), (x1, z - h * 0.3), (x1, z + h * 0.45), (xc + (x1 - xc) * 0.45, z + h), (xc + (x0 - xc) * 0.45, z + h), (x0, z + h * 0.45)]
        return _upright(plate(o, 'plate_trim', ch=0.012, depth=0.03), y - 0.105)
    P += [gusset(-1.3, -0.7, -1, t, False), gusset(0.7, 1.3, 1, t, False), gusset(-0.3, 0.3, 0, b, True)]
    P += [gusset(-2, -1.7, -2, b, True), gusset(1.7, 2, 2, b, True)]
    P.append(bolts([(x + dx, y - 0.106, z) for x, z in ((-1, t), (1, t), (0, b)) for dx in (-0.2, 0.2)], 0.024, normal=(0, -1, 0), mat='plate_trim'))
    # services: a main and a copper line in saddles, junction box
    P.append(pipe([(-2, y - 0.25, -0.86), (2, y - 0.25, -0.86)], 0.085, segs=10, caps=False, mat='plate_trim'))
    P.append(pipe([(-2, y - 0.2, -1.06), (2, y - 0.2, -1.06)], 0.038, segs=8, caps=False, mat='metal_dark'))
    for x in (-1.5, 0.5):
        P.append(b1((0.09, 0.3, 0.4), (x, y - 0.2, -0.93), 'metal_dark', 0.02))
        P.append(cylinder(0.11, 0.07, 10, axis=(1, 0, 0), loc=(x + 0.22, y - 0.25, -0.86), mat='metal_dark'))
    P.append(b1((0.5, 0.2, 0.36), (1.0, y - 0.13, -1.22), 'hull_secondary', 0.025))
    P.append(_upright(plate(cut_rect(-0.17, -0.11, 0.17, 0.11, 0.03), 'plate_trim', ch=0.01, depth=0.02, holes=[(slot(0, 0, 0.2, 0.05), 0.01, 'metal_dark')]),
                      y - 0.245, 0, 1.0, -1.22))
    P.append(pipe([(0.78, y - 0.14, -1.3), (0.4, y - 0.14, -1.42), (-0.3, y - 0.12, -1.4), (-1.0, y - 0.12, -1.12)], 0.022, segs=6, curve=True, samples=3, mat='copper'))
    return P


def kit_light_post():
    """Flood light: stands at the origin on the edge lip, arm and lamp reach towards -Y."""
    P = [extrude_polygon(cut_rect(-0.2, -0.2, 0.2, 0.2, 0.06), 0.1, bevel=0.015, segs=1, mat='plate_trim'),
         bolts([(sx * 0.145, sy * 0.145, 0.099) for sx in (-1, 1) for sy in (-1, 1)], 0.026, mat='plate_trim')]
    P.append(lathe([(0.14, 0.08), (0.14, 0.62, .015), (0.1, 0.72, .015), (0.078, 0.8), (0.066, 3.5), (0.085, 3.52), (0.085, 3.62), (0.06, 3.66)], 12, cap=False, mat='metal_dark'))
    P.append(cylinder(0.146, 0.13, 12, loc=(0, 0, 0.42), mat='hazard'))
    for a in range(45, 360, 90):
        P.append(xform(strut((0.12, 0, 0.1), (0.185, 0, 0.1), 0.03, 0.02, 'plate_trim'), rot=(0, 0, a)))
        P.append(xform(poly([(0.13, -0.014, 0.1), (0.13, 0.014, 0.1), (0.21, -0.014, 0.1), (0.21, 0.014, 0.1), (0.13, -0.014, 0.34), (0.13, 0.014, 0.34)],
                            [(0, 2, 4), (1, 5, 3), (2, 3, 5, 4)], 'plate_trim'), rot=(0, 0, a)))
    # control box and conduit on the outer side
    P.append(b1((0.22, 0.13, 0.36), (0, 0.12, 1.35), 'hull_primary', 0.02))
    P.append(xform(plate(cut_rect(-0.075, -0.12, 0.075, 0.12, 0.02), 'hull_secondary', ch=0.008, depth=0.015, holes=[(slot(0, 0.05, 0.09, 0.03), 0.008, 'metal_dark')]),
                   rot=(90, 0, 180), loc=(0, 0.192, 1.35)))
    P.append(pipe([(0, 0.11, 1.5), (0, 0.095, 3.4)], 0.018, segs=6, caps=False, mat='metal_dark'))
    P += [b1((0.09, 0.06, 0.05), (0, 0.085, z), 'metal_dark', 0.008) for z in (2.0, 2.7, 3.3)]
    # swept arm: a box section that bends over the deck, with a tension stay
    prof = [(-0.05, -0.055), (0.05, -0.055), (0.05, 0.055), (-0.05, 0.055)]
    P.append(sweep(prof, [(0, 0, 3.55), (0, -0.02, 4.0), (0, -0.2, 4.36), (0, -0.55, 4.55), (0, -0.98, 4.6)], fillet=0.3, fillet_segs=3, up=None, mat='hull_secondary'))
    P.append(pipe([(0, -0.07, 3.6), (0, -0.62, 4.5)], 0.018, segs=6, caps=False, mat='plate_trim'))
    P.append(cylinder(0.075, 0.17, 12, axis=(1, 0, 0), loc=(0, -1.0, 4.6), bevel=0.012, bevel_segs=1, mat='plate_trim'))
    # lamp head: tapered housing, cooling fins, top fairing, recessed lens under a hood
    H = [tapered_box((0.5, 0.86, 0.13), top=(0.78, 0.86), bevel=0.018, segs=1, loc=(0, 0, 0.03), mat='hull_secondary'),
         plate(cut_rect(-0.16, -0.36, 0.16, -0.12, 0.04), 'hull_primary', z=0.115, ch=0.012, depth=0.03)]
    H += [b1((0.024, 0.34, 0.07), (x, 0.1, 0.12), 'metal_dark', 0.0) for x in (-0.13, -0.065, 0, 0.065, 0.13)]
    H.append(xform(plate(cut_rect(-0.25, -0.43, 0.25, 0.43, 0.05), 'plate_trim', ch=0.012, depth=0.03, holes=[(cut_rect(-0.19, -0.36, 0.19, 0.3, 0.05), 0.02, None, 0.015)]),
                   rot=(180, 0, 0), loc=(0, 0, -0.055)))
    H.append(xform(plate(cut_rect(-0.19, -0.36, 0.19, 0.3, 0.05), 'light_strip', ch=0, skirt=False), rot=(180, 0, 0), loc=(0, 0, -0.037)))
    P.append(xform(join(H), rot=(-12, 0, 0), loc=(0, -1.38, 4.56)))
    return P


SLOPE = (0, -math.sin(math.atan2(RISE, 4)), math.cos(math.atan2(RISE, 4)))
TILES = {
    'kit_floor_path': dict(fn=kit_floor_path, focus=(1.1, -0.6, 0), zoom=2.4),
    'kit_floor_open': dict(fn=kit_floor_open, focus=(0.9, -0.9, 0), zoom=2.4),
    'kit_floor_plain_a': dict(fn=kit_floor_plain_a, focus=(0.6, 0.3, 0), zoom=2.4),
    'kit_floor_plain_b': dict(fn=kit_floor_plain_b, focus=(0.4, 0.7, 0), zoom=2.4),
    'kit_pad_build': dict(fn=kit_pad_build, focus=(1.1, -1.1, 0.2), zoom=2.4),
    'kit_edge_straight': dict(fn=kit_edge_straight, focus=(0.6, -2.4, -0.2), zoom=2.6, views=('hero', 'front', 'top', 'detail')),
    'kit_edge_corner_out': dict(fn=kit_edge_corner_out, views=('hero', 'top')),
    'kit_edge_corner_in': dict(fn=kit_edge_corner_in, views=('hero', 'top')),
    'kit_railing': dict(fn=kit_railing, focus=(0.4, -2.2, 0.5), zoom=2.4, views=('hero', 'front', 'top', 'detail')),
    'kit_ramp': dict(fn=kit_ramp, focus=(1.8, -0.4, 0.5), zoom=2.2, flats=(SLOPE, (1, 0, 0), (-1, 0, 0)), views=('hero', 'side', 'top', 'detail')),
    'kit_pillar': dict(fn=kit_pillar, views=('hero', 'top')),
    'kit_underside': dict(fn=kit_underside, focus=(0.9, -2.2, -1.1), zoom=2.2, views=('hero', 'front', 'low', 'detail')),
    'kit_light_post': dict(fn=kit_light_post, focus=(0, -1.0, 4.4), zoom=4, views=('hero', 'side', 'low', 'detail')),
}

# ------------------------------------------------------------------------------------------ mock platform

MAP = ('BBB==BBB',        # row 0 = +Y side; '=' path, 'B' pad, 'o' open floor, 'a' / 'b' filler decks
       'BoobaooB',
       'BoooaooB',
       'BBB^bBBB',        # '^' ramp (rises towards +Y): everything above this row lies 1.5 m higher
       '========',
       'BBaBBbBB')


def kit_assembly():
    """A 8 x 6 cell platform on two levels built only from the kit tiles (preview, not exported)."""
    lib = {}
    for i, (name, t) in enumerate(TILES.items()):
        o = join(t['fn'](), name)
        prepare_mesh(o)
        lib[name] = o
    r = root('kit_assembly')
    H, W = len(MAP), len(MAP[0])
    up = lambda c, q: RISE if q < 3 else 0.0
    n = [0]

    def put(name, x, y, z, rot=0):
        o = lib[name].copy()                       # linked duplicate: shares the mesh
        bpy.context.scene.collection.objects.link(o)
        o.name = f'{name[4:]}_{n[0]}'
        n[0] += 1
        o.rotation_euler = (0, 0, math.radians(rot))
        o.location = (x, y, z)
        o.parent = r
    solid = lambda c, q: 0 <= q < H and 0 <= c < W
    sides = ((0, 1, 0), (1, 0, 90), (0, -1, 180), (-1, 0, 270))          # (dc, dq, rotation of a -Y side piece)
    for q in range(H):
        for c in range(W):
            ch, x, y, z = MAP[q][c], (c - W / 2 + 0.5) * 4, (H / 2 - q - 0.5) * 4, up(c, q)
            nm = {'=': 'kit_floor_path', 'B': 'kit_pad_build', 'o': 'kit_floor_open', 'a': 'kit_floor_plain_a', 'b': 'kit_floor_plain_b', '^': 'kit_ramp'}[ch]
            put(nm, x, y, z, 90 if ch == '=' and q == 4 else (90 * ((c * 3 + q) % 4) if ch in 'ab' else 0))
            for dc, dq, rot in sides:
                a = math.radians(rot)
                if solid(c + dc, q + dq):
                    if up(c + dc, q + dq) < z and MAP[q + dq][c + dc] != '^':       # step between the levels: skirts as retaining wall
                        put('kit_edge_straight', x, y, z, rot)
                    continue
                put('kit_edge_straight', x, y, 0, rot)
                if z:
                    put('kit_edge_straight', x, y, z, rot)
                put('kit_underside', x, y, 0, rot)
                if ch != '=':
                    put('kit_railing', x, y, z, rot)
                if (c + q) % 3 == 0 and ch == 'B':
                    ox, oy = 2.26 * math.sin(a), -2.26 * math.cos(a)
                    tx, ty = 2 * math.cos(a), 2 * math.sin(a)
                    put('kit_light_post', x + ox + tx, y + oy + ty, z, rot + 180)
                px, py = 1.5 * math.sin(a) + 1.5 * math.cos(a), -1.5 * math.cos(a) + 1.5 * math.sin(a)
                for k in range(3):
                    put('kit_pillar', x + px, y + py, -0.5 - k)
            for (d1, d2, rot) in ((0, 1, 0), (1, 2, 90), (2, 3, 180), (3, 0, 270)):
                if not solid(c + sides[d1][0], q + sides[d1][1]) and not solid(c + sides[d2][0], q + sides[d2][1]):
                    for zz in {0.0, z}:
                        put('kit_edge_corner_out', x, y, zz, rot)
    for o in lib.values():
        bpy.data.objects.remove(o)
    return r


def prepare_mesh(o):
    shade(o)
    weighted_normals([o])


if __name__ == '__main__':
    for i, (name, t) in enumerate(TILES.items()):
        if not wants(name):
            continue
        reset_scene(seed=i + 1)
        clean_flats(t.get('flats', ((0, 0, 1),)))
        r = root(name)
        part(name.replace('kit_', '') + '_mesh', t['fn'](), parent=r)
        finish(r, name, kind='kit', budget=(200, 3000), ground=False, focus=t.get('focus'), zoom=t.get('zoom'), views=t.get('views', DECK_VIEWS))

    if wants('kit_assembly') and cli_args()['render']:
        reset_scene(seed=50)
        r = kit_assembly()
        a = cli_args()
        out = os.path.join(a['out'] or PREVIEWS_DIR, 'kit_assembly.png')
        render_view(r, out, dict(yaw=32, pitch=36, lens=60, zoom=1.12, label=''), res=(2400, 1350), samples=a['samples'] or 64)
