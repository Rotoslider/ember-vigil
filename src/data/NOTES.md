# src/data notes
- [done] applied tools/balance/recommended-data.patch
- [done] src/sim/{combat,sim}.test.ts read tables instead of literals
- [done] Crusher threat/bounty 100 -> 108 (worth.ts enemies, 68 games: outcome 0.65 -> 0.70 vs 0.72 scripted)
- [done] Wisp tier 4 -> 3: debut moves from the wave-5 surge to wave 4. Adaptive director, 51 games each: first flight
  6.4 -> 3.4 wisps (veteran), 5.4 -> 3.5 (nightmare); cores lost in that wave 0.41 -> 0.02 and 0.90 -> 0.14.
  Tiers 5/6 were tried: bigger first flights (11-16). The heuristic (unbound) can still open with 30+ wisps: needs a cap
  in src/director (data cannot express a count).
- [done, NOT adopted] Nightmare step, 272 games per cell (17 maps x seeds 1-16), wins competent / expert:
  as is (budget 1.25) 50.5% / 71%; budget 1.4 + count 1.35: 47.5% / 69%; budget 1.5 + count 1.45: 50.5% / 68%.
  Differences are within noise (about +-3). More budget pays itself back as bounty. budget 1.4 + interest 0.004
  (seeds 1-8 only): 50% / 68%, against 54% / 70% as is. Table left alone.
- [done] README tables (src/data/readme.gen.ts), tools/balance/README.md results
- [idea] Nightmare enemyHp 1.75: 44% competent / 61% expert (272 games each); ~1.70 if the competent row must drop
- [request] src/director: cap the first flight of flyers (few units while enemyPerformance.wisp.sent is 0)
