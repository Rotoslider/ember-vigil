# enemies-d notes (flyers)
- `_enemies_d_wings.py`: `Wing(le, te)` airfoil - skin / armour plate / rib / spar all placed by (s, c) wing coordinates. Reusable for any flyer.
- **enemy_wisp** done (9.7k tris, 1.60 m long, 1.92 m span): bone lance head, 4 crystal-membrane wings in an X, 3-segment tail + crystal stinger. Belly hooks close round `core_anchor` (0, -0.07, 0.22): carry the core at about 0.4 scale.
- **enemy_manta** done (26.5k tris, 4.63 m span, 5.21 m with tail): nested wings `wing_L1 -> wing_L2` (inner +-20, outer +-16 deg; checked at both flap extremes, no gaps), cephalic fins as `jaw_L/R`, 5-segment tail. `core_anchor` (0, 0, 0.47): sized for a full 0.8 m core between the belly talons (not tested with the core model).
