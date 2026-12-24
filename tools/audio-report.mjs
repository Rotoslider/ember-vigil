#!/usr/bin/env node
/**
 * Measures the whole audio module and writes docs/AUDIO_REPORT.md plus WAVs in data/audio-report/ (git-ignored).
 *
 *   node tools/audio-report.mjs [options]
 *   --only sfx,repeat,spatial,battle,music,voice,runtime   run some sections; the others keep their last numbers
 *   --record            capture new battle logs (otherwise data/audio-report/logs/*.json is reused if present)
 *   --baseline          store this run as the "before" column of the report
 *   --no-wav            skip writing WAV files
 *   --md                only rebuild the Markdown from the last results
 *
 * How: a private Vite server (no hot reload, own cache) and headless system Chrome. Battles are real missions
 * (/dev/mission.html: real sim, view systems and auto-builder) run on a virtual 60 fps clock, so machine load
 * cannot change them; every call into the audio module is logged with its game time. The log is then replayed
 * through the real mixer, SFX player and music engine in an OfflineAudioContext, so no capture can drop out.
 * The "runtime" section is the only one on the wall clock (autoplay unlock, leaked loops, live context).
 */
import { chromium } from 'playwright';
import { createServer } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMarkdown } from './audio-report-md.mjs';
