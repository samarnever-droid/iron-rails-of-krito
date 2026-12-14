#!/usr/bin/env node
/**
 * Mass Screenshot & Color-Science Comparison Lab for "IRON RAILS OF KRITO".
 *
 * Captures all 10 ColorLayerConfig presets across 7 key scenes (70 screenshots)
 * using frozen deterministic frames (`setPausedForScreenshot(true)`), computes
 * luminance/clipping/contrast telemetry, and generates labeled 2x5 per-scene
 * contact sheets plus a Top-3 Finalists cross-scene comparison grid via Pillow.
 *
 * Usage:
 *   node scripts/color-layer-lab.mjs
 *   node scripts/color-layer-lab.mjs --skip-build
 *   node scripts/color-layer-lab.mjs --sheets-only --finalists=agx-ashen-vow,arcane-oil-canvas,aces-iron-hearth
 */

import { execSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { PNG } from 'pngjs';

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'artifacts', 'color-lab');
const PORT = Number(process.env.COLOR_LAB_PORT || 4174);
const BASE_URL = `http://127.0.0.1:${PORT}/`;

const ARGS = process.argv.slice(2);
const SKIP_BUILD = ARGS.includes('--skip-build');
const SHEETS_ONLY = ARGS.includes('--sheets-only');
const finalistsArg = ARGS.find((a) => a.startsWith('--finalists='));
const DEFAULT_FINALISTS = ['agx-ashen-vow', 'arcane-oil-canvas', 'aces-iron-hearth'];
const FINALISTS = finalistsArg
  ? finalistsArg
      .slice('--finalists='.length)
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3)
  : DEFAULT_FINALISTS;

const SCENES = [
  { id: 'title', label: 'Title Screen (Key Art & Obsidian/Brass UI)', settleMs: 1200 },
  { id: 'scene-1a-feast', label: 'Scene 1A — Farmhouse Last Meal (Lantern Warmth & Skin)', settleMs: 1100 },
  { id: 'scene-1a-hallway', label: 'Scene 1A — Collapsing Hallway (Wood & Urgency HUD)', settleMs: 450 },
  { id: 'scene-1b-rubble', label: 'Scene 1B — Krito Rubble & Armored Train (Dusk & Steel)', settleMs: 1100 },
  { id: 'scene-2-train', label: 'Scene 2 — Armored Train Interior (Riveted Iron & Faces)', settleMs: 1100 },
  { id: 'scene-3-combat', label: 'Scene 3 — Southern Breach & Colossus (Canyon & HUD)', settleMs: 550 },
  { id: 'scene-3-training', label: 'Scene 3 — Garrison Aerial Flight (Canyon Sky & Brass)', settleMs: 550 },
];

fs.mkdirSync(OUT_DIR, { recursive: true });

function analyzeImageMetrics(filePath) {
  const buf = fs.readFileSync(filePath);
  const png = PNG.sync.read(buf);
  const { width, height, data } = png;
  const totalPixels = width * height;
  const hist = new Uint32Array(256);

  let lumSum = 0;
  let lumSqSum = 0;
  let satSum = 0;
  let shadowClip = 0;
  let highlightClip = 0;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const lumBin = Math.max(0, Math.min(255, Math.round(lum)));
    hist[lumBin]++;

    lumSum += lum;
    lumSqSum += lum * lum;
    if (lum < 8) shadowClip++;
    if (lum > 247) highlightClip++;

    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    satSum += maxC > 0 ? (maxC - minC) / maxC : 0;
  }

  const percentile = (p) => {
    const target = totalPixels * p;
    let acc = 0;
    for (let b = 0; b < 256; b++) {
      acc += hist[b];
      if (acc >= target) return b;
    }
    return 255;
  };

  const meanLum = lumSum / totalPixels;
  const stdLum = Math.sqrt(Math.max(0, lumSqSum / totalPixels - meanLum * meanLum));
  const meanSat = satSum / totalPixels;

  return {
    width,
    height,
    meanLum: Number(meanLum.toFixed(2)),
    stdLum: Number(stdLum.toFixed(2)),
    p05Lum: percentile(0.05),
    p50Lum: percentile(0.5),
    p95Lum: percentile(0.95),
    shadowClipPct: Number(((shadowClip / totalPixels) * 100).toFixed(2)),
    highlightClipPct: Number(((highlightClip / totalPixels) * 100).toFixed(2)),
    meanSaturation: Number(meanSat.toFixed(3)),
    isBlank: meanLum < 2.5 || stdLum < 2.0,
  };
}

async function waitForServer(url, timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server at ${url} did not start within ${timeoutMs}ms`);
}

async function waitFrames(page, count = 3) {
  await page.evaluate(
    (n) =>
      new Promise((resolve) => {
        let i = 0;
        const step = () => {
          if (++i >= n) resolve();
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count,
  );
}

function generateSheetsViaTempJson(layersMeta, sceneList, finalists) {
  const manifestPath = path.join(OUT_DIR, '_sheet_manifest.json');
  fs.writeFileSync(
    manifestPath,
    JSON.stringify({ outDir: OUT_DIR, layers: layersMeta, scenes: sceneList, finalists }, null, 2),
  );

  const pyScript = `
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

with open(sys.argv[1], "r", encoding="utf-8") as f:
    payload = json.load(f)

out_dir = payload["outDir"]
layers = payload["layers"]
scenes = payload["scenes"]
finalists = payload["finalists"]

def load_font(path, size):
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.load_default()

FONT_BOLD = load_font("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 20)
FONT_TITLE = load_font("/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf", 28)
FONT_SUB = load_font("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 15)
FONT_MONO = load_font("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 13)

BG = (11, 13, 16)
CARD_BG = (19, 23, 29)
BORDER = (74, 62, 44)
BRASS = (227, 194, 122)
TEXT = (237, 226, 208)
MUTED = (164, 155, 142)
ACCENT = (217, 78, 40)

TILE_W = 640
TILE_H = 360
LABEL_H = 62
PAD = 16
HEADER_H = 84

def draw_per_scene_sheet(scene):
    sid = scene["id"]
    slabel = scene["label"]
    cols = 5
    rows = 2
    grid_w = PAD + cols * (TILE_W + PAD)
    grid_h = HEADER_H + PAD + rows * (TILE_H + LABEL_H + PAD)

    canvas = Image.new("RGB", (grid_w, grid_h), BG)
    draw = ImageDraw.Draw(canvas)

    draw.rectangle([0, 0, grid_w, HEADER_H], fill=(16, 19, 24))
    draw.line([0, HEADER_H - 1, grid_w, HEADER_H - 1], fill=BORDER, width=2)
    draw.text((24, 14), "IRON RAILS OF KRITO — COLOR LAYER EXPERIMENT", font=FONT_TITLE, fill=BRASS)
    draw.text((24, 50), f"SCENE: {slabel}  ({sid})   |   10 Cinematic Color Layers (2x5 Frozen-Frame A/B)", font=FONT_SUB, fill=TEXT)

    for idx, layer in enumerate(layers[:10]):
        col = idx % cols
        row = idx // cols
        x0 = PAD + col * (TILE_W + PAD)
        y0 = HEADER_H + PAD + row * (TILE_H + LABEL_H + PAD)

        img_path = os.path.join(out_dir, sid, f"{layer['id']}.png")
        draw.rectangle([x0 - 2, y0 - 2, x0 + TILE_W + 2, y0 + TILE_H + LABEL_H + 2], fill=CARD_BG, outline=BORDER, width=2)

        if os.path.exists(img_path):
            im = Image.open(img_path).convert("RGB").resize((TILE_W, TILE_H), Image.Resampling.LANCZOS)
            canvas.paste(im, (x0, y0))
        else:
            draw.text((x0 + 20, y0 + 160), f"MISSING: {img_path}", font=FONT_BOLD, fill=ACCENT)

        ly = y0 + TILE_H
        draw.rectangle([x0, ly, x0 + TILE_W, ly + LABEL_H], fill=(16, 19, 24))
        draw.line([x0, ly, x0 + TILE_W, ly], fill=BORDER, width=1)
        tm = layer.get("toneMapper", "?").upper()
        title_line = f"#{idx+1}  {layer['name']}  [{tm}]"
        draw.text((x0 + 12, ly + 8), title_line, font=FONT_BOLD, fill=BRASS)
        meta_line = (
            f"id={layer['id']}  |  exp={layer.get('exposure', 1):.2f}  con={layer.get('contrast', 1):.2f}  "
            f"sat={layer.get('saturation', 1):.2f}  vib={layer.get('vibrance', 0):+.2f}  temp={layer.get('temperature', 0):+.2f}"
        )
        draw.text((x0 + 12, ly + 36), meta_line, font=FONT_MONO, fill=MUTED)

    out_path = os.path.join(out_dir, f"contact_{sid}.png")
    canvas.save(out_path, optimize=True)
    print(f"[SHEET] Wrote {out_path} ({grid_w}x{grid_h})")

for s in scenes:
    draw_per_scene_sheet(s)

layer_by_id = {l["id"]: l for l in layers}
fin_layers = [layer_by_id[fid] for fid in finalists if fid in layer_by_id]
if not fin_layers:
    fin_layers = layers[:3]

fin_scenes = [s for s in scenes if s["id"] != "title"][:6]
if len(fin_scenes) < 6:
    fin_scenes = scenes[:6]

COLS = len(fin_layers)
ROWS = len(fin_scenes)
COL_HDR_H = 54
ROW_HDR_W = 240
FT_W = 580
FT_H = 326
F_PAD = 14
F_HDR_H = 86

fg_w = ROW_HDR_W + F_PAD + COLS * (FT_W + F_PAD)
fg_h = F_HDR_H + COL_HDR_H + F_PAD + ROWS * (FT_H + F_PAD)

fcanvas = Image.new("RGB", (fg_w, fg_h), BG)
fdraw = ImageDraw.Draw(fcanvas)
fdraw.rectangle([0, 0, fg_w, F_HDR_H], fill=(16, 19, 24))
fdraw.line([0, F_HDR_H - 1, fg_w, F_HDR_H - 1], fill=BRASS, width=2)
fdraw.text((24, 14), "IRON RAILS OF KRITO — TOP-3 COLOR LAYER FINALISTS", font=FONT_TITLE, fill=BRASS)
fdraw.text((24, 52), "Cross-Scene Side-by-Side Comparison Across All 6 Key 3D Environments", font=FONT_SUB, fill=TEXT)

for c, fl in enumerate(fin_layers):
    cx = ROW_HDR_W + F_PAD + c * (FT_W + F_PAD)
    cy = F_HDR_H + 8
    fdraw.rectangle([cx, cy, cx + FT_W, cy + COL_HDR_H - 10], fill=(24, 28, 36), outline=BRASS if c == 0 else BORDER, width=2)
    tag = "WINNER / #1" if c == 0 else f"FINALIST #{c+1}"
    fdraw.text((cx + 12, cy + 8), f"{tag}: {fl['name']} [{fl.get('toneMapper','').upper()}]", font=FONT_BOLD, fill=BRASS if c == 0 else TEXT)

for r, sc in enumerate(fin_scenes):
    ry = F_HDR_H + COL_HDR_H + F_PAD + r * (FT_H + F_PAD)
    fdraw.rectangle([F_PAD, ry, ROW_HDR_W - 6, ry + FT_H], fill=(17, 20, 26), outline=BORDER, width=1)
    parts = sc["label"].split(" — ")
    fdraw.text((F_PAD + 12, ry + 24), parts[0], font=FONT_BOLD, fill=BRASS)
    if len(parts) > 1:
        sub = parts[1].replace(" (", "\\n(")
        fdraw.multiline_text((F_PAD + 12, ry + 56), sub, font=FONT_SUB, fill=TEXT, spacing=6)
    fdraw.text((F_PAD + 12, ry + FT_H - 32), sc["id"], font=FONT_MONO, fill=MUTED)

    for c, fl in enumerate(fin_layers):
        cx = ROW_HDR_W + F_PAD + c * (FT_W + F_PAD)
        img_path = os.path.join(out_dir, sc["id"], f"{fl['id']}.png")
        fdraw.rectangle([cx - 1, ry - 1, cx + FT_W + 1, ry + FT_H + 1], outline=BRASS if c == 0 else BORDER, width=2 if c == 0 else 1)
        if os.path.exists(img_path):
            im = Image.open(img_path).convert("RGB").resize((FT_W, FT_H), Image.Resampling.LANCZOS)
            fcanvas.paste(im, (cx, ry))

fout = os.path.join(out_dir, "contact_top3_finalists.png")
fcanvas.save(fout, optimize=True)
print(f"[SHEET] Wrote {fout} ({fg_w}x{fg_h})")
`;

  const res = spawnSync('python3', ['-c', pyScript, manifestPath], {
    stdio: 'inherit',
    encoding: 'utf-8',
  });
  if (res.status !== 0) {
    throw new Error(`Python Pillow sheet generator exited with code ${res.status}`);
  }
}

async function main() {
  if (SHEETS_ONLY) {
    const metricsPath = path.join(OUT_DIR, 'color-lab-metrics.json');
    if (!fs.existsSync(metricsPath)) {
      throw new Error(`--sheets-only requires existing ${metricsPath}`);
    }
    const existing = JSON.parse(fs.readFileSync(metricsPath, 'utf-8'));
    generateSheetsViaTempJson(existing.layers, SCENES, FINALISTS);
    return;
  }

  if (!SKIP_BUILD) {
    console.log('[COLOR-LAB] Building production bundle (npm run build)...');
    execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
  } else {
    console.log('[COLOR-LAB] Skipping build (--skip-build).');
  }

  console.log(`[COLOR-LAB] Starting vite preview on ${BASE_URL}...`);
  const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--host', '127.0.0.1', '--strictPort'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let browser;
  const consoleErrors = [];
  const pageErrors = [];
  let layersMeta = [];
  const results = [];

  try {
    await waitForServer(BASE_URL, 25000);
    console.log('[COLOR-LAB] Preview server ready.');

    const chromePath = fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined;
    browser = await chromium.launch({
      ...(chromePath ? { executablePath: chromePath } : {}),
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-webgl',
        '--ignore-gpu-blocklist',
        '--enable-unsafe-swiftshader',
        '--no-sandbox',
        '--disable-dev-shm-usage',
      ],
    });

    const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = await context.newPage();

    await page.addInitScript(() => {
      const origRaf = window.requestAnimationFrame.bind(window);
      const held = [];
      window.__LAB_HOLD_RAF__ = false;
      window.requestAnimationFrame = (cb) => {
        if (window.__LAB_HOLD_RAF__) {
          held.push(cb);
          return -1;
        }
        return origRaf(cb);
      };
      window.__LAB_RELEASE_RAF__ = () => {
        window.__LAB_HOLD_RAF__ = false;
        while (held.length > 0) {
          const fn = held.shift();
          origRaf(fn);
        }
      };
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
        console.error(`[CONSOLE ERROR] ${msg.text()}`);
      }
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
      console.error(`[PAGE ERROR] ${err.message}`);
    });

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForFunction(
      () =>
        Boolean(
          window.__THREE_GAME_TEST_HOOKS__ &&
            typeof window.__THREE_GAME_TEST_HOOKS__.setColorLayer === 'function' &&
            typeof window.__THREE_GAME_TEST_HOOKS__.listColorLayers === 'function',
        ),
      { timeout: 60000 },
    );
    await page.waitForTimeout(1200);

    const rawLayers = await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.listColorLayers());
    layersMeta = [];
    for (const item of rawLayers) {
      if (typeof item === 'string') {
        const cfg = await page.evaluate((id) => {
          window.__THREE_GAME_TEST_HOOKS__.setColorLayer(id);
          return typeof window.__THREE_GAME_TEST_HOOKS__.getColorLayer === 'function'
            ? window.__THREE_GAME_TEST_HOOKS__.getColorLayer()
            : { id, name: id };
        }, item);
        layersMeta.push(cfg && typeof cfg === 'object' ? cfg : { id: item, name: item });
      } else if (item && typeof item === 'object') {
        layersMeta.push(item);
      }
    }
    console.log(`[COLOR-LAB] Discovered ${layersMeta.length} color layers: ${layersMeta.map((l) => l.id).join(', ')}`);

    for (const scene of SCENES) {
      const sceneDir = path.join(OUT_DIR, scene.id);
      fs.mkdirSync(sceneDir, { recursive: true });

      console.log(`\n[COLOR-LAB] === Scene: ${scene.id} ===`);
      await page.evaluate(() => {
        window.__LAB_RELEASE_RAF__?.();
        window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(false);
      });
      await page.evaluate(async (sId) => {
        await window.__THREE_GAME_TEST_HOOKS__.setState(sId);
      }, scene.id);
      await waitFrames(page, 2);
      await page.waitForTimeout(scene.settleMs);

      // Freeze simulation so every color layer renders on the exact same 3D frame!
      await page.evaluate(() => window.__THREE_GAME_TEST_HOOKS__.setPausedForScreenshot(true));
      await waitFrames(page, 1);

      let firstTitleShot = null;
      for (const layer of layersMeta) {
        const outPng = path.join(sceneDir, `${layer.id}.png`);
        if (scene.id === 'title' && firstTitleShot) {
          fs.copyFileSync(firstTitleShot, outPng);
        } else {
          await page.evaluate((lid) => {
            window.__LAB_RELEASE_RAF__?.();
            window.__THREE_GAME_TEST_HOOKS__.setColorLayer(lid);
          }, layer.id);
          await waitFrames(page, 2);
          await page.evaluate(() => {
            window.__LAB_HOLD_RAF__ = true;
          });

          await page.screenshot({ path: outPng, animations: 'allow', timeout: 120000 });
          if (scene.id === 'title') firstTitleShot = outPng;
        }
        const metrics = analyzeImageMetrics(outPng);
        results.push({ scene: scene.id, layer: layer.id, path: outPng, ...metrics });
        console.log(
          `  [${scene.id.padEnd(16)}] ${layer.id.padEnd(22)} lum=${String(metrics.meanLum).padStart(6)} ` +
            `std=${String(metrics.stdLum).padStart(5)} p05=${String(metrics.p05Lum).padStart(3)} p95=${String(metrics.p95Lum).padStart(3)} ` +
            `blkClip=${String(metrics.shadowClipPct).padStart(5)}% whtClip=${String(metrics.highlightClipPct).padStart(5)}% sat=${metrics.meanSaturation}`,
        );
      }
      await page.evaluate(() => window.__LAB_RELEASE_RAF__?.());
    }

    await context.close();
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    if (!server.killed) server.kill('SIGKILL');
  }

  const blankShots = results.filter((r) => r.isBlank);
  const report = {
    timestamp: new Date().toISOString(),
    totalScreenshots: results.length,
    blankCount: blankShots.length,
    consoleErrorCount: consoleErrors.length,
    pageErrorCount: pageErrors.length,
    consoleErrors,
    pageErrors,
    layers: layersMeta,
    scenes: SCENES,
    results,
  };

  const metricsPath = path.join(OUT_DIR, 'color-lab-metrics.json');
  fs.writeFileSync(metricsPath, JSON.stringify(report, null, 2));
  console.log(`\n[COLOR-LAB] Metrics written to ${metricsPath}`);
  console.log(`[COLOR-LAB] Total shots: ${results.length}, blank=${blankShots.length}, consoleErr=${consoleErrors.length}, pageErr=${pageErrors.length}`);

  generateSheetsViaTempJson(layersMeta, SCENES, FINALISTS);

  if (blankShots.length > 0 || consoleErrors.length > 0 || pageErrors.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[COLOR-LAB] FATAL:', err);
  process.exit(1);
});
