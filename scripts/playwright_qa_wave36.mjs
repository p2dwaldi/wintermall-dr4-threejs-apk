#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w36_live";
fs.mkdirSync(TMP, { recursive: true });

const devServer = spawn("./node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", "4264", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
const prodServer = spawn("./node_modules/.bin/vite", ["preview", "--host", "localhost", "--port", "4265", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });

async function waitForServer(url, ms = 20000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try { const r = await fetch(url); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Server timeout: " + url);
}

async function auditHudViewport(page, label) {
  return page.evaluate((lbl) => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const selectors = ["#wm-hp-card", "#wm-top-center-slot", ".wm-tr", "#wm-weapon-card", "#wm-unified-bar", "#wm-combo-wrap"];
    const rects = [];
    let clips = 0;
    let totalHudArea = 0;
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || parseFloat(cs.opacity || "1") < 0.05) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      rects.push({ sel, left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) });
      totalHudArea += r.width * r.height;
      if (r.left < -1 || r.top < -1 || r.right > W + 1 || r.bottom > H + 1) clips++;
    }
    let overlaps = 0;
    const overlapPairs = [];
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) {
          overlaps++;
          overlapPairs.push([a.sel, b.sel]);
        }
      }
    }
    // Check central 50% x 50% gameplay box is 100% clear of HUD panels
    const cLeft = W * 0.25, cRight = W * 0.75, cTop = H * 0.25, cBottom = H * 0.75;
    let centerBlocked = false;
    for (const r of rects) {
      if (r.left < cRight && r.right > cLeft && r.top < cBottom && r.bottom > cTop) {
        centerBlocked = true;
      }
    }
    const hudCoveragePct = Number(((totalHudArea / Math.max(1, W * H)) * 100).toFixed(2));
    return { label: lbl, viewport: { W, H }, overlaps, overlapPairs, clips, centerClear: !centerBlocked, hudCoveragePct, rects };
  }, label);
}

async function auditStartScreenSchema(page, label) {
  return page.evaluate((lbl) => {
    const W = window.innerWidth;
    const H = window.innerHeight;
    const panel = document.querySelector(".wm-panel");
    const svg = document.querySelector("#wm-controller-schema");
    const pr = panel ? panel.getBoundingClientRect() : null;
    const sr = svg ? svg.getBoundingClientRect() : null;
    const txt = panel ? (panel.textContent || "") : "";
    const hasBrand = /xbox|playstation|nintendo|dualshock|dualsense|joy-con|razer/i.test(txt);
    const hasEszett = txt.includes("ß");
    const panelFits = Boolean(pr && pr.left >= -2 && pr.top >= -2 && pr.right <= W + 2 && pr.bottom <= H + 2);
    const svgFits = Boolean(sr && sr.width > 120 && sr.height > 80 && sr.right <= W + 2 && sr.bottom <= H + 2);
    return { label: lbl, viewport: { W, H }, hasSvg: Boolean(svg), panelFits, svgFits, hasBrand, hasEszett };
  }, label);
}

const consoleErrors = [];
const pageErrors = [];

try {
  await Promise.all([waitForServer("http://127.0.0.1:4264"), waitForServer("http://localhost:4265")]);
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  // PART A: PRODUCTION DIST SECURITY PROOF
  const prodPage = await browser.newPage({ viewport: { width: 915, height: 412 } });
  const prodErrors = [];
  prodPage.on("pageerror", (e) => prodErrors.push(String(e)));
  await prodPage.goto("http://localhost:4265", { waitUntil: "domcontentloaded", timeout: 90000 });
  await prodPage.waitForTimeout(2000);
  const prodQaHookProof = await prodPage.evaluate(() => ({
    hostname: window.location.hostname,
    qaHookType: typeof window.__WINTERMALL_QA__,
    hasVignette: Boolean(document.querySelector(".cinema-vignette")),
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

  // PART B: FULL WAVE 36 VERIFICATION
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4264", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), null, { timeout: 90000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(1800);

  // Start Screen SVG Controller Schema checks across 1280x720, 844x390, and 915x412 (Panel 4)
  await page.evaluate(() => window.__WINTERMALL_QA__.setMode("start"));
  await page.waitForTimeout(300);
  const startDesktop = await auditStartScreenSchema(page, "start_1280x720");

  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(250);
  const startCompact = await auditStartScreenSchema(page, "start_844x390");

  await page.setViewportSize({ width: 915, height: 412 });
  await page.waitForTimeout(350);
  const startS23 = await auditStartScreenSchema(page, "start_915x412");
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_start_controller_schema.png") });

  // Switch back to Desktop 1280x720 for 18-zone budgets + scene audit + camera & combat tests
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(250);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const hasEszettInUI = await page.evaluate(() => (document.body.innerText || "").includes("ß"));
  const wave36CamCombat = await page.evaluate(() => window.__WINTERMALL_QA__.testWave36CameraAndCombat());

  // 18-Zone Budget Audit
  const zonesToCheck = [
    ["atrium", "EG"], ["atrium", "OG1"], ["santa_plaza", "EG"], ["food_court", "EG"],
    ["medieval_wing", "EG"], ["security_shelter", "EG"], ["shopping_gallery", "EG"],
    ["parking_lot", "EG"], ["biohazard_checkpoint", "EG"], ["doomsday_bunker", "EG"],
    ["radar_armored_convoy", "EG"], ["ferris_wheel_ruin", "EG"], ["backhouse_corridor", "EG"],
    ["loading_dock", "EG"], ["ug_garage", "UG"], ["ug_utility", "UG"],
    ["ug_warehouse", "UG"], ["ug_secret_stash", "UG"],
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
    await page.waitForTimeout(140);
    const st2 = await page.evaluate(() => window.__WINTERMALL_QA__.getStats());
    const key = fl === "OG1" ? z + "_OG1" : z;
    zoneBudgets[key] = { dc: st2.drawCalls, tris: st2.triangles };
    if (st2.drawCalls > maxDC) maxDC = st2.drawCalls;
    if (st2.triangles > maxTris) maxTris = st2.triangles;
    if (st2.drawCalls > 250 || st2.triangles > 135000) {
      budgetViolations.push({ zone: key, dc: st2.drawCalls, tris: st2.triangles });
    }
  }

  // Walkable DR4 Shops Check
  const walkableShopsTest = await page.evaluate(() => {
    const shops = window.__WINTERMALL_QA__.getWalkableShops ? window.__WINTERMALL_QA__.getWalkableShops() : [];
    const results = [];
    for (const testId of ["hardware", "toys", "deli", "pharmacy"]) {
      results.push(window.__WINTERMALL_QA__.walkIntoShop(testId, 3.6));
    }
    return { shopCount: shops.length, results };
  });
  const walkableShopsOk =
    walkableShopsTest.shopCount >= 6 &&
    walkableShopsTest.results.every((r) => r.insideShop === true && r.backWallBlocked === true);

  // Desktop 1280x720 HUD Audit
  await page.evaluate(() => {
    window.__WINTERMALL_QA__.setMode("playing");
    window.__WINTERMALL_QA__.setUiScale(100);
    window.__WINTERMALL_QA__.teleport("atrium", "EG");
  });
  await page.waitForTimeout(350);
  const hudDesktop = await auditHudViewport(page, "desktop_1280x720_100");

  // Compact Phone Landscape 844x390 HUD Audit
  await page.setViewportSize({ width: 844, height: 390 });
  await page.waitForTimeout(300);
  const hudPhone844 = await auditHudViewport(page, "phone_844x390_100");

  // S23 Ultra Landscape 915x412 HUD Audit + Panel 1 (EG Atrium Active Play)
  await page.setViewportSize({ width: 915, height: 412 });
  await page.evaluate(() => {
    window.__WINTERMALL_QA__.setUiScale(100);
    window.__WINTERMALL_QA__.setShowcaseAngle("w26_atrium_nextgen");
  });
  await page.waitForTimeout(450);
  const hudPhone915 = await auditHudViewport(page, "s23_915x412_100");
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p1_s23_atrium_hud.png") });

  // S23 Ultra Landscape 915x412 Panel 2 (BUTCHER & DELI + Live Boss/Toast/Banner Action HUD!)
  await page.evaluate(() => {
    window.__WINTERMALL_QA__.setShowcaseAngle("w32_butcher_interior");
    window.__WINTERMALL_QA__.triggerLiveActionHud();
  });
  await page.waitForTimeout(450);
  const hudPhone915Action = await auditHudViewport(page, "s23_915x412_action_boss");
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p2_s23_butcher_action.png") });

  // S23 Ultra Landscape 915x412 Panel 3 (UG Tiefgarage + Crimson Volumetric Haze!)
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w32_ug_garage_backwall"));
  await page.waitForTimeout(450);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p3_s23_ug_garage.png") });

  // S23 Ultra 915x412 at 150% UI Scale Zero-Overlap Proof
  await page.evaluate(() => window.__WINTERMALL_QA__.setUiScale(150));
  await page.waitForTimeout(300);
  const hudPhone915Scale150 = await auditHudViewport(page, "s23_915x412_150");

  await browser.close();

  // Stitch 2x2 Contact Sheet
  const pyLines = [
    "from PIL import Image, ImageDraw, ImageFont",
    "import os",
    "TMP = " + JSON.stringify(TMP),
    "OUT = " + JSON.stringify(path.join(ROOT, "qa_wave36_contact_sheet.jpg")),
    "panels = [",
    "  (os.path.join(TMP, 'p1_s23_atrium_hud.png'), '1. S23 ULTRA (915x412) · EG ATRIUM · COMPACT ZERO-OVERLAP HUD · VOLUMETRIC RAYS'),",
    "  (os.path.join(TMP, 'p2_s23_butcher_action.png'), '2. S23 ULTRA (915x412) · BUTCHER & DELI · BOSS + TOAST ACTION HUD · 0 OVERLAP'),",
    "  (os.path.join(TMP, 'p3_s23_ug_garage.png'), '3. S23 ULTRA (915x412) · UG TIEFGARAGE · CRIMSON VOLUMETRIC HAZE · CLEAR SIGHTLINE'),",
    "  (os.path.join(TMP, 'p4_start_controller_schema.png'), '4. S23 ULTRA (915x412) · START SCREEN · BRAND-FREE SVG CONTROLLER SCHEMA'),",
    "]",
    "W, H, HDR = 915, 412, 32",
    "canvas = Image.new('RGB', (W * 2, (H + HDR) * 2), (12, 16, 24))",
    "draw = ImageDraw.Draw(canvas)",
    "try:",
    "  font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 13)",
    "except Exception:",
    "  font = ImageFont.load_default()",
    "for idx, (p, label) in enumerate(panels):",
    "  col, row = idx % 2, idx // 2",
    "  x0, y0 = col * W, row * (H + HDR)",
    "  draw.rectangle([x0, y0, x0 + W, y0 + HDR], fill=(20, 26, 38))",
    "  draw.text((x0 + 10, y0 + 8), label, fill=(255, 218, 138), font=font)",
    "  img = Image.open(p).convert('RGB').resize((W, H), Image.Resampling.LANCZOS)",
    "  canvas.paste(img, (x0, y0 + HDR))",
    "canvas.save(OUT, 'JPEG', quality=92)",
    "print('Saved', OUT)",
  ];
  fs.writeFileSync(path.join(TMP, "make_sheet.py"), pyLines.join("\n") + "\n");
  execSync("python3 " + path.join(TMP, "make_sheet.py"), { stdio: "inherit" });

  const camOk =
    !wave36CamCombat.unexpectedSpin &&
    wave36CamCombat.minCamDist >= 3.4 &&
    wave36CamCombat.maxCamDist <= 5.6 &&
    wave36CamCombat.maxFov <= 63.0 &&
    wave36CamCombat.bufferedComboFired >= 2 &&
    wave36CamCombat.dodgeCancelWorked;

  const hudOk =
    hudPhone915.overlaps === 0 && hudPhone915.clips === 0 && hudPhone915.centerClear && hudPhone915.hudCoveragePct <= 16.0 &&
    hudPhone915Action.overlaps === 0 && hudPhone915Action.clips === 0 && hudPhone915Action.centerClear &&
    hudPhone844.overlaps === 0 && hudPhone844.clips === 0 && hudPhone844.centerClear &&
    hudDesktop.overlaps === 0 && hudDesktop.clips === 0 && hudDesktop.centerClear &&
    hudPhone915Scale150.overlaps === 0 && hudPhone915Scale150.clips === 0;

  const startOk =
    startS23.hasSvg && startS23.panelFits && startS23.svgFits && !startS23.hasBrand && !startS23.hasEszett &&
    startCompact.hasSvg && startCompact.panelFits && startCompact.svgFits &&
    startDesktop.hasSvg && startDesktop.panelFits && startDesktop.svgFits;

  const wave36Pass =
    Boolean(modelsOk) &&
    Boolean(walkableShopsOk) &&
    Boolean(camOk) &&
    Boolean(hudOk) &&
    Boolean(startOk) &&
    maxDC <= 250 &&
    maxTris <= 135000 &&
    budgetViolations.length === 0 &&
    prodQaHookProof.qaHookType === "undefined" &&
    !distHasQaHookAssign &&
    !distHasLocalhostBypass &&
    !distHasGmSelfElevate &&
    sceneAudit.transmissionCount === 0 &&
    zeroCheck.touchElementsCount === 0 &&
    !zeroCheck.hasVibrationCalls &&
    zeroCheck.brandNamesInUI.length === 0 &&
    !hasEszettInUI &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    prodErrors.length === 0;

  const telemetry = {
    wave: 36,
    timestamp: new Date().toISOString(),
    wave36Pass,
    modelsOk,
    camOk,
    hudOk,
    startOk,
    wave36CamCombat,
    hudAudits: { hudPhone915, hudPhone915Action, hudPhone844, hudDesktop, hudPhone915Scale150 },
    startScreenAudits: { startS23, startCompact, startDesktop },
    maxDC,
    maxTris,
    budget: { maxDC: 250, maxTris: 135000 },
    budgetViolations,
    zoneBudgets,
    walkableShopsOk,
    prodQaHookProof,
    distHasQaHookAssign,
    distHasLocalhostBypass,
    distHasGmSelfElevate,
    transmissionCount: sceneAudit.transmissionCount,
    zeroCheck,
    hasEszettInUI,
    errors: { consoleErrors, pageErrors, prodErrors },
  };

  fs.writeFileSync(path.join(ROOT, "qa_wave36_telemetry.json"), JSON.stringify(telemetry, null, 2) + "\n");
  console.log("=== WAVE 36 QA SUMMARY ===");
  console.log(JSON.stringify({
    wave36Pass, camOk, hudOk, startOk, walkableShopsOk,
    wave36CamCombat,
    hudCoverage: {
      s23_100: hudPhone915.hudCoveragePct,
      s23_action_overlaps: hudPhone915Action.overlaps,
      phone844_overlaps: hudPhone844.overlaps,
      desktop_overlaps: hudDesktop.overlaps,
      s23_150_overlaps: hudPhone915Scale150.overlaps,
      s23_150_clips: hudPhone915Scale150.clips,
    },
    startScreen: { s23: startS23.panelFits && startS23.svgFits, compact844: startCompact.panelFits && startCompact.svgFits, desktop: startDesktop.panelFits && startDesktop.svgFits },
    maxDC, maxTris, budgetViolations,
    prodQaHookType: prodQaHookProof.qaHookType,
    distHasQaHookAssign, distHasGmSelfElevate,
    transmissionCount: sceneAudit.transmissionCount,
    zeroCheck, hasEszettInUI,
    errorCounts: { console: consoleErrors.length, page: pageErrors.length, prod: prodErrors.length },
  }, null, 2));

  if (!wave36Pass) process.exitCode = 1;
} finally {
  devServer.kill("SIGTERM");
  prodServer.kill("SIGTERM");
}
