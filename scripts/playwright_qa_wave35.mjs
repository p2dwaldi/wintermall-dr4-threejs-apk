#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w35_live";
fs.mkdirSync(TMP, { recursive: true });

const devServer = spawn("./node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", "4254", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
const prodServer = spawn("./node_modules/.bin/vite", ["preview", "--host", "localhost", "--port", "4255", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });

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
  await Promise.all([waitForServer("http://127.0.0.1:4254"), waitForServer("http://localhost:4255")]);
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  // PART A: PRODUCTION DIST SECURITY PROOF
  const prodPage = await browser.newPage({ viewport: { width: 915, height: 412 } });
  const prodErrors = [];
  prodPage.on("pageerror", (e) => prodErrors.push(String(e)));
  await prodPage.goto("http://localhost:4255", { waitUntil: "domcontentloaded", timeout: 90000 });
  await prodPage.waitForTimeout(2200);
  const prodQaHookProof = await prodPage.evaluate(() => ({
    hostname: window.location.hostname,
    qaHookType: typeof window.__WINTERMALL_QA__,
    hasSetPlayerId: Boolean(window.__WINTERMALL_QA__ && window.__WINTERMALL_QA__.setPlayerId),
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

  // PART B: FULL DEV-MODE WAVE-24 VERIFICATION & 18-ZONE BUDGETS
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4254", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), null, { timeout: 90000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(2400);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const hasEszettInUI = await page.evaluate(() => (document.body.innerText || "").includes("ß"));
  const wave18Persist = await page.evaluate(() => window.__WINTERMALL_QA__.testWave18Persistence());
  const wave19Systems = await page.evaluate(() => window.__WINTERMALL_QA__.testWave19Systems());
  const wave28Camera = await page.evaluate(() => window.__WINTERMALL_QA__.testWave28Camera());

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
    await page.waitForTimeout(160);
    const st2 = await page.evaluate(() => window.__WINTERMALL_QA__.getStats());
    const key = fl === "OG1" ? z + "_OG1" : z;
    zoneBudgets[key] = { dc: st2.drawCalls, tris: st2.triangles };
    if (st2.drawCalls > maxDC) maxDC = st2.drawCalls;
    if (st2.triangles > maxTris) maxTris = st2.triangles;
    if (st2.drawCalls > 250 || st2.triangles > 135000) {
      budgetViolations.push({ zone: key, dc: st2.drawCalls, tris: st2.triangles });
    }
  }


  // WAVE 31 WALKABLE DR4 SHOPS QA ASSERTION: Walk Hank straight through open sliding glass doorways into OG1 & EG shops + verify back-wall collision!
  const walkableShopsTest = await page.evaluate(() => {
    const shops = window.__WINTERMALL_QA__.getWalkableShops ? window.__WINTERMALL_QA__.getWalkableShops() : [];
    const results = [];
    for (const testId of ["hardware", "toys", "deli", "pharmacy"]) {
      const r = window.__WINTERMALL_QA__.walkIntoShop(testId, 3.6);
      results.push(r);
    }
    return { shopCount: shops.length, results };
  });
  const walkableShopsOk =
    walkableShopsTest.shopCount >= 6 &&
    walkableShopsTest.results.every((r) => r.insideShop === true && r.backWallBlocked === true);

  // PANEL 1: Atrium Graphics Leap (HDR-PMREM, Hero & Contact Shadows, Gift Pyramids, Organic Hunched Zombies, Hank + Ana, Rich Mall Density!)
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w26_atrium_nextgen"));
  await page.waitForTimeout(600);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p1_atrium_leap_w24.png") });

  const readHudBanner = () => page.evaluate(() => ({
    bannerTitle: (document.querySelector("#wm-sb-title")?.textContent || "").trim(),
    bannerSub: (document.querySelector("#wm-sb-sub")?.textContent || "").trim(),
    zoneBadge: (document.querySelector("#wm-zone")?.textContent || "").trim(),
  }));

  // PANEL 2: WINTER HARDWARE (OG1)
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w32_hardware_interior"));
  await page.waitForTimeout(600);
  const hudPanel2 = await readHudBanner();
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p2_arch_cart_w24.png") });

  // PANEL 3: BUTCHER & DELI (EG)
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w32_butcher_interior"));
  await page.waitForTimeout(600);
  const hudPanel3 = await readHudBanner();
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p3_foodcourt_gino_w24.png") });

  // PANEL 4: UG TIEFGARAGE
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w32_ug_garage_backwall"));
  await page.waitForTimeout(350);
  const hudPanel4 = await readHudBanner();
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_char_realism_trio_w24.png") });

  const ecgHudCheck = await page.evaluate(() => ({
    hasEcgSvg: Boolean(document.querySelector("#wm-ecg-svg")),
    bpmText: (document.querySelector("#wm-ecg-bpm")?.textContent || "").trim(),
  }));
  const hudBannersOk =
    hudPanel2.bannerTitle.includes("WINTER HARDWARE") &&
    hudPanel2.zoneBadge.toLowerCase().includes("hardware") &&
    hudPanel3.bannerTitle.includes("BUTCHER & DELI") &&
    hudPanel3.zoneBadge.toLowerCase().includes("butcher") &&
    hudPanel4.bannerTitle.includes("TIEFGARAGE") &&
    hudPanel4.zoneBadge.toLowerCase().includes("garage");

  // S23 Ultra 915x412 150% HUD check + Pause Menu Brand-Free Controller Legend (strict telemetry proof!)
  await page.setViewportSize({ width: 915, height: 412 });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w22_s23_hud_150"));
  await page.waitForTimeout(450);

  const hudScale150Proof = await page.evaluate(() => {
    const tlEl = document.querySelector(".wm-tl") || document.body;
    const rawScale = getComputedStyle(tlEl).getPropertyValue("--wm-hud-scale").trim();
    const cssScale = parseFloat(rawScale || "1");
    const selectors = [".wm-tl", ".wm-tc", ".wm-tr", ".wm-bl", ".wm-br"];
    const rects = [];
    let clips = 0;
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (!el || getComputedStyle(el).display === "none") continue;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) continue;
      rects.push({ sel, left: Math.round(r.left), top: Math.round(r.top), right: Math.round(r.right), bottom: Math.round(r.bottom) });
      if (r.left < -1 || r.top < -1 || r.right > window.innerWidth + 1 || r.bottom > window.innerHeight + 1) clips++;
    }
    let overlaps = 0;
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        if (a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top) overlaps++;
      }
    }
    return { viewport: { width: window.innerWidth, height: window.innerHeight }, cssScale, overlaps, clips, rects };
  });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w23_s23_pause_legend_150"));
  await page.waitForTimeout(550);

  const pauseLegendProof = await page.evaluate(() => {
    const grid = document.querySelector(".wm-legend-grid");
    const rows = document.querySelectorAll(".wm-legend-row");
    const txt = grid ? (grid.textContent || "") : "";
    const hasEszett = txt.includes("ß");
    const hasBrand = /xbox|playstation|nintendo|dualshock|dualsense|joy-con|razer/i.test(txt);
    const panel = document.querySelector(".wm-panel");
    const pr = panel ? panel.getBoundingClientRect() : null;
    return {
      legendVisible: Boolean(grid && rows.length >= 10),
      rowCount: rows.length,
      hasEszett,
      hasBrand,
      panelFitsViewport: Boolean(pr && pr.left >= -2 && pr.right <= window.innerWidth + 2),
    };
  });
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_s23_pause_legend_w24.png") });

  await browser.close();

  const pyLines = [
    "from PIL import Image, ImageDraw, ImageFont",
    "import os",
    "TMP = " + JSON.stringify(TMP),
    "OUT = " + JSON.stringify(path.join(ROOT, "qa_wave35_contact_sheet.jpg")),
    "panels = [",
    "  (os.path.join(TMP, 'p1_atrium_leap_w24.png'), '1. EG ATRIUM · HORROR-DIRECTOR CONTRAST · TACTICAL FLASHLIGHT · ECG HUD'),",
    "  (os.path.join(TMP, 'p2_arch_cart_w24.png'), '2. WINTER HARDWARE (OG1) · SINGLE HERO MURAL · CLEAN PEGBOARD · FLASHLIGHT'),",
    "  (os.path.join(TMP, 'p3_foodcourt_gino_w24.png'), '3. BUTCHER & DELI (EG) · SINGLE CHALKBOARD · FLASHLIGHT ON BUTCHER · 0 QUADS'),",
    "  (os.path.join(TMP, 'p4_char_realism_trio_w24.png'), '4. UG TIEFGARAGE · CRIMSON BACKLIGHT · WET CONCRETE · TACTICAL FLASHLIGHT'),",
    "]",
    "W, H, HDR = 960, 540, 34",
    "canvas = Image.new('RGB', (W * 2, (H + HDR) * 2), (14, 18, 26))",
    "draw = ImageDraw.Draw(canvas)",
    "try:",
    "  font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 15)",
    "except Exception:",
    "  font = ImageFont.load_default()",
    "for idx, (p, label) in enumerate(panels):",
    "  col, row = idx % 2, idx // 2",
    "  x0, y0 = col * W, row * (H + HDR)",
    "  draw.rectangle([x0, y0, x0 + W, y0 + HDR], fill=(22, 28, 40))",
    "  draw.text((x0 + 12, y0 + 9), label, fill=(255, 218, 138), font=font)",
    "  img = Image.open(p).convert('RGB')",
    "  scale = min(W / img.width, H / img.height)",
    "  nw, nh = int(img.width * scale), int(img.height * scale)",
    "  img = img.resize((nw, nh), Image.Resampling.LANCZOS)",
    "  canvas.paste(img, (x0 + (W - nw) // 2, y0 + HDR + (H - nh) // 2))",
    "canvas.save(OUT, 'JPEG', quality=90)",
    "print('Saved', OUT)",
  ];
  fs.writeFileSync(path.join(TMP, "make_sheet.py"), pyLines.join("\n") + "\n");
  execSync("python3 " + path.join(TMP, "make_sheet.py"), { stdio: "inherit" });

  const wave35Pass =
    Boolean(modelsOk) &&
    Boolean(walkableShopsOk) &&
    Boolean(hudBannersOk) &&
    Boolean(sceneAudit.polyHavenHdriLoaded) &&
    maxDC <= 250 &&
    maxTris <= 135000 &&
    budgetViolations.length === 0 &&
    prodQaHookProof.qaHookType === "undefined" &&
    prodQaHookProof.hasVignette &&
    !distHasQaHookAssign &&
    !distHasLocalhostBypass &&
    !distHasGmSelfElevate &&
    hudScale150Proof.cssScale === 1.5 &&
    hudScale150Proof.overlaps === 0 &&
    hudScale150Proof.clips === 0 &&
    pauseLegendProof.legendVisible &&
    !pauseLegendProof.hasEszett &&
    !pauseLegendProof.hasBrand &&
    pauseLegendProof.panelFitsViewport &&
    sceneAudit.transmissionCount === 0 &&
    zeroCheck.touchElementsCount === 0 &&
    !zeroCheck.hasVibrationCalls && zeroCheck.brandNamesInUI.length === 0 &&
    !hasEszettInUI &&
    Boolean(wave18Persist && wave18Persist.cratePersisted && wave18Persist.staffModelsOk) &&
    Boolean(wave19Systems && wave19Systems.hasUgBlackout && wave19Systems.hasFerrisFlare && !wave19Systems.gmAuthorizedDefault) &&
    Boolean(wave28Camera && wave28Camera.walkFov >= 57 && wave28Camera.walkFov <= 59 && wave28Camera.sprintFov >= 63.5 && wave28Camera.shoulderOffset >= 0.45 && wave28Camera.collisionPullIn > 0.12 && wave28Camera.punchMag > 0.004 && Math.abs(wave28Camera.bloomThreshold - 0.90) < 0.01 && Math.abs(wave28Camera.bloomStrength - 0.36) < 0.01) &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    prodErrors.length === 0;

  const telemetry = {
    wave: 35,
    timestamp: new Date().toISOString(),
    wave35Pass,
    modelsOk,
    maxDC,
    maxTris,
    budget: { maxDC: 250, maxTris: 135000 },
    budgetViolations,
    zoneBudgets,
    prodQaHookProof,
    distHasQaHookAssign,
    distHasLocalhostBypass,
    distHasGmSelfElevate,
    hudScale150Proof,
    pauseLegendProof,
    sceneAudit,
    zeroCheck,
    hasEszettInUI,
    wave18Persist,
    wave19Systems,
    wave28Camera,
    walkableShopsOk,
    walkableShopsTest,
    hudBannersOk,
    ecgHudCheck,
    hudBanners: { panel2: hudPanel2, panel3: hudPanel3, panel4: hudPanel4 },
    errors: { consoleErrors, pageErrors, prodErrors },
  };

  fs.writeFileSync(path.join(ROOT, "qa_wave35_telemetry.json"), JSON.stringify(telemetry, null, 2) + "\n");
  console.log("=== WAVE 35 QA SUMMARY ===");
  console.log(JSON.stringify({
    wave35Pass, modelsOk, maxDC, maxTris, budgetViolations,
    prodQaHookType: prodQaHookProof.qaHookType,
    hasVignette: prodQaHookProof.hasVignette,
    distHasQaHookAssign, distHasLocalhostBypass, distHasGmSelfElevate,
    hudScale150: { cssScale: hudScale150Proof.cssScale, overlaps: hudScale150Proof.overlaps, clips: hudScale150Proof.clips },
    pauseLegendProof,
    transmissionCount: sceneAudit.transmissionCount,
    polyHavenHdriLoaded: sceneAudit.polyHavenHdriLoaded,
    hudBannersOk,
    hudBanners: { p2: hudPanel2, p3: hudPanel3, p4: hudPanel4 },
    zeroCheck, hasEszettInUI, wave28Camera,
    errorCounts: { console: consoleErrors.length, page: pageErrors.length, prod: prodErrors.length },
  }, null, 2));

  if (!wave35Pass) process.exitCode = 1;
} finally {
  devServer.kill("SIGTERM");
  prodServer.kill("SIGTERM");
}
