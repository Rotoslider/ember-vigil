"""EMBER VIGIL shared Blender modelling library.

    import os, sys
    sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))
    from lib import *

See assets/blender/README.md for the cheat-sheet, the script template and the modelling
playbook.  Modules: core (scene, placement), prims (primitives), ops (bevel / boolean / arrays
/ join), detail (hard-surface kit), organic (alien + biome kit), hier (nodes, pivots, extras),
materials (palette), vcolor (COLOR_0 bake), validate, export, render, pipeline (finish)."""
from .core import *       # noqa: F401,F403
from .ops import *        # noqa: F401,F403
from .prims import *      # noqa: F401,F403
from .hier import *       # noqa: F401,F403
from .materials import *  # noqa: F401,F403
from .detail import *     # noqa: F401,F403
from .organic import *    # noqa: F401,F403
from .vcolor import *     # noqa: F401,F403
from .validate import *   # noqa: F401,F403
from .export import *     # noqa: F401,F403
from .render import *     # noqa: F401,F403
from .pipeline import *   # noqa: F401,F403
