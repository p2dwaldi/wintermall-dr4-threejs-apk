#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w18_live";
fs.mkdirSync(TMP, { recursive: true });

const devServer = spawn("./node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", "4220", "--strictPort"], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"],
});
const prodServer = spawn("./node_modules/.bin/vite", ["preview", "--host", "localhost", "--port", "4221", "--strictPort"], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"],
});

async function waitForServer(url, ms = 20000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try { const r = await fetch(url); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Server timeout: " + url);
}

const consoleErrors = [];
const pageErrors = [];

try {
  await Promise.all([
    waitForServer("http://127.0.0.1:4220"),
    waitForServer("http://localhost:4221"),
  ]);

  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  // PART A: PRODUCTION DIST SECURITY PROOF (ZERO QA HOOK & ZERO GM SELF-ELEVATION!)
  const prodPage = await browser.newPage({ viewport: { width: 915, height: 412 } });
  const prodErrors = [];
  prodPage.on("pageerror", (e) => prodErrors.push(String(e)));
  await prodPage.goto("http://localhost:4221", { waitUntil: "domcontentloaded", timeout: 90000 });
  await prodPage.waitForTimeout(2200);
  const prodQaHookProof = await prodPage.evaluate(() => ({
    hostname: window.location.hostname,
    qaHookType: typeof window.__WINTERMALL_QA__,
    hasSetPlayerId: Boolean(window.__WINTERMALL_QA__ && window.__WINTERMALL_QA__.setPlayerId),
  }));
  await prodPage.close();

  const distAssetsDir = path.join(ROOT, "dist", "assets");
  const distJsFiles = fs.readdirSync(distAssetsDir).filter((f) => f.endsWith(".js"));
  let distHasLocalhostBypass = false;
  let distHasQaHookAssign = false;
  let distHasGmSelfElevate = false;
  for (const f of distJsFiles) {
    const code = fs.readFileSync(path.join(distAssetsDir, f), "utf8");
    if (code.includes('hostname==="localhost"') || code.includes('hostname==="127.0.0.1"')) distHasLocalhostBypass = true;
    if (code.includes("__WINTERMALL_QA__=")) distHasQaHookAssign = true;
    if (code.includes("GM-Profil freigeschaltet")) distHasGmSelfElevate = true;
  }

  // PART B: FULL DEV-MODE GAMEPLAY, WAVE-18 RIG/PERF/PERSISTENCE, 18-ZONE BUDGETS & VISUAL QA
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4220", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), null, { timeout: 90000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(700);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const hasEszettInUI = await page.evaluate(() => (document.body.innerText || "").includes("ß"));
  const wave17Audit = await page.evaluate(() => window.__WINTERMALL_QA__.testWave17Systems());
  const wave18Persist = await page.evaluate(() => window.__WINTERMALL_QA__.testWave18Persistence());

  const zonesToCheck = [
    ["atrium", "EG"],
    ["atrium", "OG1"],
    ["santa_plaza", "EG"],
    ["food_court", "EG"],
    ["medieval_wing", "EG"],
    ["security_shelter", "EG"],
    ["shopping_gallery", "EG"],
    ["parking_lot", "EG"],
    ["biohazard_checkpoint", "EG"],
    ["doomsday_bunker", "EG"],
    ["radar_armored_convoy", "EG"],
    ["ferris_wheel_ruin", "EG"],
    ["backhouse_corridor", "EG"],
    ["loading_dock", "EG"],
    ["ug_garage", "UG"],
    ["ug_utility", "UG"],
    ["ug_warehouse", "UG"],
    ["ug_secret_stash", "UG"],
  ];

  const zoneBudgets = {};
  let maxDC = 0;
  let maxTris = 0;
  const budgetViolations = [];

  for (const [z, fl] of zonesToCheck) {
    await page.evaluate(([zone, floor]) => {
      window.__WINTERMALL_QA__.setMode("playing");
      return window.__WINTERMALL_QA__.teleport(zone, floor);
    }, [z, fl]);
    await page.waitForTimeout(160);
    const st2 = await page.evaluate(() => window.__WINTERMALL_QA__.getStats());
    const key = fl === "OG1" ? z + "_OG1" : z;
    zoneBudgets[key] = { dc: st2.drawCalls, tris: st2.triangles };
    if (st2.drawCalls > maxDC) maxDC = st2.drawCalls;
    if (st2.triangles > maxTris) maxTris = st2.triangles;
    if (st2.drawCalls > 240 || st2.triangles > 140000) {
      budgetViolations.push({ zone: key, dc: st2.drawCalls, tris: st2.triangles, dcLimit: 240, triLimit: 140000 });
    }
  }

  // Panel 1: Atrium close-up — Fixed zombies (ZERO hand spikes!) + Info Kiosk + Hot Cocoa Vending + Grounded Crates
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("atrium_living_w17"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p1_atrium_w18.png") });

  // Panel 2: Parking Transition — Finja's Barricade Gate + 360deg Snowy Winter Outer Terrain (ZERO beige strip!)
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("barricade_parking_w17"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p2_barricade_w18.png") });

  // Panel 3: Morgengrauen Dawn Exterior — 0 stars + 360deg Alpine Ridge + Ferris Wheel + Snowplow
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("morgengrauen_w17"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p3_morgengrauen_w18.png") });

  // Panel 4: S23 Ultra 915x412 Live 150% HUD Scaling + Enlarged 2.5D Diorama Map proof
  await page.setViewportSize({ width: 915, height: 412 });
  await page.evaluate(() => {
    window.__WINTERMALL_QA__.setShowcaseAngle("atrium_living_w17");
    window.__WINTERMALL_QA__.setUiScale(150);
    window.__WINTERMALL_QA__.openFullMap();
  });
  await page.waitForTimeout(450);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_s23_150_map_w18.png") });

  // Restore scale 100
  await page.evaluate(() => window.__WINTERMALL_QA__.setUiScale(100));

  await browser.close();

  // Stitch 2x2 contact sheet (1920x1080) with crisp panel labels
  execSync(`python3 -c '
from PIL import Image, ImageDraw, ImageFont
panels = [
  ("1. Atrium: ZERO Zombie Hand-Spikes + Info Kiosk + Vending + Grounded Crates", "${TMP}/p1_atrium_w18.png"),
  ("2. Parking Transition: Finja Barricade + 360deg Winter Snowfield (ZERO Beige Void)", "${TMP}/p2_barricade_w18.png"),
  ("3. Morgengrauen Dawn Exterior: ZERO Stars + 360deg Alpine Ridge + Ferris Wheel", "${TMP}/p3_morgengrauen_w18.png"),
  ("4. S23 Ultra 915x412: 150% HUD Scaling + Enlarged 2.5D Diorama Map", "${TMP}/p4_s23_150_map_w18.png"),
]
W, H = 960, 540
sheet = Image.new("RGB", (W * 2, H * 2), (10, 14, 22))
draw = ImageDraw.Draw(sheet)
for idx, (label, p) in enumerate(panels):
  im = Image.open(p).convert("RGB").resize((W, H), Image.LANCZOS)
  x = (idx % 2) * W
  y = (idx // 2) * H
  sheet.paste(im, (x, y))
  draw.rectangle([x + 10, y + 8, x + 760, y + 32], fill=(10, 14, 24))
  draw.text((x + 18, y + 13), label, fill=(255, 226, 158))
sheet.save("${ROOT}/qa_wave18_contact_sheet.jpg", quality=92)
print("Saved qa_wave18_contact_sheet.jpg")
'`);

  const wave18Pass =
    modelsOk === true &&
    prodQaHookProof.qaHookType === "undefined" &&
    !distHasLocalhostBypass &&
    !distHasQaHookAssign &&
    !distHasGmSelfElevate &&
    wave18Persist.cratePersisted === true &&
    wave18Persist.staffModelsOk === true &&
    sceneAudit.transmissionCount === 0 &&
    zeroCheck.touchElementsCount === 0 &&
    zeroCheck.hasVibrationCalls === false &&
    zeroCheck.brandNamesInUI.length === 0 &&
    !hasEszettInUI &&
    maxDC <= 240 &&
    maxTris <= 140000 &&
    budgetViolations.length === 0 &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    prodErrors.length === 0;

  const summary = {
    wave18Pass,
    modelsOk,
    prodQaHookProof,
    distHasLocalhostBypass,
    distHasQaHookAssign,
    distHasGmSelfElevate,
    wave18Persist,
    wave17Audit,
    sceneAudit,
    zeroCheck,
    hasEszettInUI,
    maxDC,
    maxTris,
    budgetViolations,
    zoneBudgets,
    consoleErrors,
    pageErrors,
    prodErrors,
  };

  fs.writeFileSync(path.join(ROOT, "qa_wave18_telemetry.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  if (!wave18Pass) process.exitCode = 1;
} finally {
  devServer.kill("SIGTERM");
  prodServer.kill("SIGTERM");
}
