"""Heavy-armour helpers shared by husk.py and crusher.py (layered plates, marginal spikes)."""
from lib import *  # noqa: F401,F403
from enemies._chorus_common import Shell, blade, both


def grow(sh, d, f0=0.0, f1=1.0, **kw):
    """Second armour layer: a Shell on the same section as ``sh``, ``d`` metres outside it, over the stretch f0..f1 of its length."""
    lerp = lambda a, b, t: tuple(x + (y - x) * t for x, y in zip(a, b))        # noqa: E731
    return Shell(sh.p0.lerp(sh.p1, f0), sh.p0.lerp(sh.p1, f1), tuple(x + d for x in lerp(sh.s0, sh.s1, f0)), tuple(x + d for x in lerp(sh.s0, sh.s1, f1)),
                 **{'square': 2 / sh.e, **kw})


def edge_spikes(sh, L, v=0.86, us=(0.80,), back=0.9, w=0.068):
    """Marginal bone thorns that serrate the outline, swept to the rear."""
    out = []
    for u in us:
        p, n = sh.at(u, v)
        d = (n + V((0.25, back, 0.0))).normalized()
        out.append(blade([p - d * w * 0.9, p + d * L * 0.5, p + d * L + V((0, L * 0.35, 0.02))], w, w * 0.56, root_mat='chitin_dark', root=0.22, samples=2))
    return both(out)
