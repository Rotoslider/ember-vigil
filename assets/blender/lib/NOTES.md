# asset-lib running notes

Done
- lib (core, prims, ops, detail, organic, hier, materials, vcolor, validate, export, render, pipeline); `finish()` works end to end.
- Sentry Mk I-III exported to public/models with contact sheets in assets/previews; checked in the engine viewer (faces +Z, on the ground).
- tools/build-models.mjs (parallel, --only, --no-render, pass/fail summary); README.md with both templates run as written.
- Vertex colours: faces whose corners are all hidden in collars (rods, antenna whips) now take AO from the face centre.
- Contact sheet caption has its own strip under the tiles, so it no longer covers the model.

Known limits
- AO is per vertex: big n-gons need extra rings or `densify`. Baking takes 3-15 s per model depending on machine load.
- The README API tables were generated from the docstrings; update the row when you change a signature.

Next: nothing required.
