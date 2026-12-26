#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w17_live";
fs.mkdirSync(TMP, { recursive: true });

const devServer = spawn("./node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", "4218", "--strictPort"], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"],
});
const prodServer = spawn("./node_modules/.bin/vite", ["preview", "--host", "localhost", "--port", "4219", "--strictPort"], {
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
    waitForServer("http://127.0.0.1:4218"),
    waitForServer("http://localhost:4219"),
  ]);

  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  // PART A: PRODUCTION DIST SECURITY PROOF (ZERO QA HOOK ON localhost)
  const prodPage = await browser.newPage({ viewport: { width: 915, height: 412 } });
  const prodErrors = [];
  prodPage.on("pageerror", (e) => prodErrors.push(String(e)));
  await prodPage.goto("http://localhost:4219", { waitUntil: "domcontentloaded", timeout: 90000 });
  await prodPage.waitForTimeout(2500);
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
  for (const f of distJsFiles) {
    const code = fs.readFileSync(path.join(distAssetsDir, f), "utf8");
    if (code.includes('hostname==="localhost"') || code.includes('hostname==="127.0.0.1"')) distHasLocalhostBypass = true;
    if (code.includes("__WINTERMALL_QA__=")) distHasQaHookAssign = true;
  }

  // PART B: FULL DEV-MODE GAMEPLAY, WAVE-17 LIVING MALL, 18-ZONE BUDGETS, HUD & VISUAL QA
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4218", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), null, { timeout: 90000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(700);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const hasEszettInUI = await page.evaluate(() => (document.body.innerText || "").includes("ß"));
  const wave17Audit = await page.evaluate(() => window.__WINTERMALL_QA__.testWave17Systems());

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
    if (st2.drawCalls > 280 || st2.triangles > 160000) {
      budgetViolations.push({ zone: key, dc: st2.drawCalls, tris: st2.triangles, dcLimit: 280, triLimit: 160000 });
    }
  }

  // Panel 1: Atrium — Mila's Info Kiosk + Hot Cocoa & Snacks Vending Machine + Breakable Wooden Supply Crates
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("atrium_living_w17"));
  await page.waitForTimeout(450);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p1_atrium_living_w17.png") });

  // Panel 2: Corridor / Parking Transition — Finja's DR4 Zombie Barricade Gate (CAUTION QUARANTINE + Red Beacon)
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("barricade_parking_w17"));
  await page.waitForTimeout(450);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p2_barricade_parking_w17.png") });

  // Panel 3: Morgengrauen Dawn Exterior — ZERO stars in warm dawn sky + 360deg Snowy Alpine Ridge + Ferris Wheel
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("morgengrauen_w17"));
  await page.waitForTimeout(450);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p3_morgengrauen_w17.png") });

  // Panel 4: Security Shelter — Muted Cardboard Boxes + Mila Wooden Crates + Unclipped DOOMSDAY PREPPER-OUTDOOR + Ana
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("safehouse_w17"));
  await page.waitForTimeout(450);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_safehouse_w17.png") });

  // S23 Ultra 915x412 True 100% / 125% / 150% HUD Scale Audit
  await page.setViewportSize({ width: 915, height: 412 });
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("safehouse_w17"));
  await page.waitForTimeout(260);

  const hudScaleMetrics = {};
  for (const sc of [100, 125, 150]) {
    await page.evaluate((s) => window.__WINTERMALL_QA__.setUiScale(s), sc);
    await page.waitForTimeout(140);
    hudScaleMetrics[sc] = await page.evaluate(() => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const selectors = [".wm-tl", ".wm-tc", ".wm-tr", ".wm-bl", ".wm-bc", "#wm-boss-wrap", "#wm-pa-ticker", "#wm-wb-prompt", ".wm-gp-badge"];
      const rects = [];
      let clips = 0;
      let gpRibbonVisible = false;
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (!el) continue;
        const st = getComputedStyle(el);
        if (st.display === "none" || parseFloat(st.opacity) < 0.05) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        if (sel === ".wm-gp-badge") gpRibbonVisible = true;
        if (r.left < -2 || r.top < -2 || r.right > vw + 2 || r.bottom > vh + 2) clips++;
        rects.push({ sel, l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height });
      }
      let overlaps = 0;
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i], b = rects[j];
          if (a.l < b.r - 1 && a.r > b.l + 1 && a.t < b.b - 1 && a.b > b.t + 1) overlaps++;
        }
      }
      const hudArea = rects.reduce((acc, x) => acc + x.w * x.h, 0);
      const freeViewportPct = Number((100 - (hudArea / (vw * vh)) * 100).toFixed(2));
      const tl = rects.find((x) => x.sel === ".wm-tl");
      const cssScale = getComputedStyle(document.getElementById("ui-root")).getPropertyValue("--wm-hud-scale").trim();
      return { cssScale: Number(cssScale), tlWidth: tl ? Number(tl.w.toFixed(1)) : 0, overlaps, clips, gpRibbonVisible, freeViewportPct };
    });
  }

  await browser.close();

  const stitchPy = [
    "from PIL import Image, ImageDraw",
    "W, H = 960, 540",
    "sheet = Image.new('RGB', (W * 2, H * 2), (10, 14, 24))",
    "draw = ImageDraw.Draw(sheet)",
    "imgs = [",
    "  ('1. Atrium: Info Kiosk + Hot Cocoa Vending + Breakable Wooden Crates', '" + path.join(TMP, "p1_atrium_living_w17.png") + "'),",
    "  ('2. Parking Transition: DR4 Zombie Barricade Gate (CAUTION + Beacon)', '" + path.join(TMP, "p2_barricade_parking_w17.png") + "'),",
    "  ('3. Morgengrauen Dawn Exterior: ZERO Stars + 360deg Alpine Ridge', '" + path.join(TMP, "p3_morgengrauen_w17.png") + "'),",
    "  ('4. Security Shelter: Muted Boxes + Unclipped Sign + Ana & Stations', '" + path.join(TMP, "p4_safehouse_w17.png") + "'),",
    "]",
    "for idx, (label, p) in enumerate(imgs):",
    "  im = Image.open(p).convert('RGB').resize((W, H), Image.LANCZOS)",
    "  x = (idx % 2) * W; y = (idx // 2) * H",
    "  sheet.paste(im, (x, y))",
    "  draw.rectangle([x + 8, y + 8, x + 640, y + 34], fill=(10, 14, 24))",
    "  draw.text((x + 16, y + 14), label, fill=(255, 214, 130))",
    "sheet.save('/workspace/wintermall-dr4/qa_wave17_contact_sheet.jpg', quality=92)",
  ].join("\n");
  fs.writeFileSync(path.join(TMP, "stitch.py"), stitchPy);
  execSync("python3 " + path.join(TMP, "stitch.py"));

  const genuineScalingOk =
    Math.abs(hudScaleMetrics[100].cssScale - 1.0) < 0.01 &&
    Math.abs(hudScaleMetrics[125].cssScale - 1.25) < 0.01 &&
    Math.abs(hudScaleMetrics[150].cssScale - 1.5) < 0.01 &&
    hudScaleMetrics[100].overlaps === 0 &&
    hudScaleMetrics[125].overlaps === 0 &&
    hudScaleMetrics[150].overlaps === 0 &&
    hudScaleMetrics[150].clips === 0 &&
    !hudScaleMetrics[100].gpRibbonVisible;

  const wave17Pass =
    wave17Audit.totalCrates === 18 &&
    wave17Audit.crateGlbLoaded &&
    wave17Audit.twoLightHitsToBreakOk &&
    wave17Audit.splintersAfterBreak > 0 &&
    wave17Audit.stillBrokenAfter60s &&
    wave17Audit.all5AudioZonesOk &&
    wave17Audit.kioskPromptOk &&
    wave17Audit.vendingPromptOk &&
    wave17Audit.vendingHealedHp === 25 &&
    wave17Audit.skyStarsAtDawn === 0;

  const telemetry = {
    wave: "17",
    timestamp: new Date().toISOString(),
    modelsOk,
    productionSecurityProof: {
      ...prodQaHookProof,
      distHasLocalhostBypass,
      distHasQaHookAssign,
      prodErrors,
      pass: prodQaHookProof.qaHookType === "undefined" && !distHasLocalhostBypass && !distHasQaHookAssign && prodErrors.length === 0,
    },
    sceneAudit,
    zeroCheck,
    hasEszettInUI,
    wave17Audit,
    wave17Pass,
    maxDC,
    maxTris,
    budgetViolations,
    zoneBudgets,
    hudScaleMetrics,
    genuineScalingOk,
    consoleErrors,
    pageErrors,
  };

  fs.writeFileSync(path.join(ROOT, "qa_wave17_telemetry.json"), JSON.stringify(telemetry, null, 2));
  console.log(JSON.stringify(telemetry, null, 2));

  if (!telemetry.productionSecurityProof.pass) process.exit(2);
  if (budgetViolations.length > 0) process.exit(3);
  if (!telemetry.genuineScalingOk) process.exit(4);
  if (!wave17Pass) process.exit(6);
  if (hasEszettInUI || zeroCheck.touchElementsCount > 0 || zeroCheck.brandNamesInUI.length > 0 || sceneAudit.transmissionCount > 0) process.exit(7);
  if (consoleErrors.length > 0 || pageErrors.length > 0) process.exit(5);
} finally {
  devServer.kill("SIGTERM");
  prodServer.kill("SIGTERM");
}
