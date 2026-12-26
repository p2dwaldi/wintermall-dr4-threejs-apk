#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w22_live";
fs.mkdirSync(TMP, { recursive: true });

const devServer = spawn("./node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", "4244", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
const prodServer = spawn("./node_modules/.bin/vite", ["preview", "--host", "localhost", "--port", "4245", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });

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
  await Promise.all([waitForServer("http://127.0.0.1:4244"), waitForServer("http://localhost:4245")]);
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  // PART A: PRODUCTION DIST SECURITY PROOF
  const prodPage = await browser.newPage({ viewport: { width: 915, height: 412 } });
  const prodErrors = [];
  prodPage.on("pageerror", (e) => prodErrors.push(String(e)));
  await prodPage.goto("http://localhost:4245", { waitUntil: "domcontentloaded", timeout: 90000 });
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

  // PART B: FULL DEV-MODE WAVE-22 VERIFICATION & 18-ZONE BUDGETS
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4244", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), null, { timeout: 90000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(2200);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const hasEszettInUI = await page.evaluate(() => (document.body.innerText || "").includes("ß"));
  const wave18Persist = await page.evaluate(() => window.__WINTERMALL_QA__.testWave18Persistence());
  const wave19Systems = await page.evaluate(() => window.__WINTERMALL_QA__.testWave19Systems());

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
    if (st2.drawCalls > 265 || st2.triangles > 145000) {
      budgetViolations.push({ zone: key, dc: st2.drawCalls, tris: st2.triangles });
    }
  }

  // PANEL 1: Atrium & Storefront Glow + Mila Planter Bench + Closed-Fist Hank + SlashFX & Ember Brand
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w22_atrium_glow_vfx"));
  await page.waitForTimeout(550);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p1_atrium_glow_w22.png") });

  // PANEL 2: AAA Mall-Santa Boss Showcase
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w22_santa_boss"));
  await page.waitForTimeout(550);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p2_santa_boss_w22.png") });

  // PANEL 3: Food Court Bistro Sets + Jana NVIDIA SimReady POS Terminal, Retail Shelf & Cordless Drill
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w22_foodcourt_retail"));
  await page.waitForTimeout(550);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p3_foodcourt_retail_w22.png") });

  // PANEL 4: S23 Ultra 915x412 GENUINE 150% HUD Gameplay + ACES-Filmic Lookdev + Centered Event Banner
  await page.setViewportSize({ width: 915, height: 412 });
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w22_s23_hud_150"));
  await page.waitForTimeout(550);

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
    const evtEl = document.querySelector("#wm-evt-wrap");
    const er = evtEl ? evtEl.getBoundingClientRect() : null;
    const eventNotClipped = Boolean(!er || er.height < 2 || (er.left >= 4 && er.right <= window.innerWidth - 4));
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      cssScale,
      overlaps,
      clips,
      eventNotClipped,
      eventText: document.querySelector("#wm-evt-txt")?.textContent || "",
      rects,
    };
  });
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_s23_hud150_w22.png") });

  await browser.close();

  const pyLines = [
    "from PIL import Image, ImageDraw, ImageFont",
    "import os",
    "TMP = " + JSON.stringify(TMP),
    "OUT = " + JSON.stringify(path.join(ROOT, "qa_wave22_contact_sheet.jpg")),
    "panels = [",
    "  (os.path.join(TMP, 'p1_atrium_glow_w22.png'), '1. ATRIUM & STOREFRONT GLOW · PLANTER BENCH · CLOSED-FIST HANK + SLASHFX/EMBER'),",
    "  (os.path.join(TMP, 'p2_santa_boss_w22.png'), '2. AAA MALL-SANTA BOSS (FINJA) · VELVET COAT, BEARD, MANIAC FACE · 0 SPIKES'),",
    "  (os.path.join(TMP, 'p3_foodcourt_retail_w22.png'), '3. FOOD COURT BISTRO SETS (MILA) + SIMREADY POS, RETAIL SHELF & DRILL (JANA)'),",
    "  (os.path.join(TMP, 'p4_s23_hud150_w22.png'), '4. GALAXY S23 ULTRA 915x412 · GENUINE 150% HUD (0 OVERLAPS) + ACES LOOKDEV'),",
    "]",
    "W, H, HDR = 960, 540, 34",
    "canvas = Image.new('RGB', (W * 2, (H + HDR) * 2), (14, 18, 26))",
    "draw = ImageDraw.Draw(canvas)",
    "try:",
    "  font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 16)",
    "except Exception:",
    "  font = ImageFont.load_default()",
    "for idx, (p, label) in enumerate(panels):",
    "  col, row = idx % 2, idx // 2",
    "  x0, y0 = col * W, row * (H + HDR)",
    "  draw.rectangle([x0, y0, x0 + W, y0 + HDR], fill=(22, 28, 40))",
    "  draw.text((x0 + 12, y0 + 8), label, fill=(255, 218, 138), font=font)",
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

  const wave22Pass =
    Boolean(modelsOk) &&
    maxDC <= 265 &&
    maxTris <= 145000 &&
    budgetViolations.length === 0 &&
    prodQaHookProof.qaHookType === "undefined" &&
    !distHasQaHookAssign &&
    !distHasLocalhostBypass &&
    !distHasGmSelfElevate &&
    hudScale150Proof.cssScale === 1.5 &&
    hudScale150Proof.overlaps === 0 &&
    hudScale150Proof.clips === 0 &&
    hudScale150Proof.eventNotClipped &&
    sceneAudit.transmissionCount === 0 &&
    zeroCheck.touchElementsCount === 0 &&
    !zeroCheck.hasVibrationCalls && zeroCheck.brandNamesInUI.length === 0 &&
    !hasEszettInUI &&
    Boolean(wave18Persist && wave18Persist.cratePersisted && wave18Persist.staffModelsOk) &&
    Boolean(wave19Systems && wave19Systems.hasUgBlackout && wave19Systems.hasFerrisFlare && !wave19Systems.gmAuthorizedDefault) &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    prodErrors.length === 0;

  const telemetry = {
    wave: 22,
    timestamp: new Date().toISOString(),
    wave22Pass,
    modelsOk,
    maxDC,
    maxTris,
    budget: { maxDC: 265, maxTris: 145000 },
    budgetViolations,
    zoneBudgets,
    prodQaHookProof,
    distHasQaHookAssign,
    distHasLocalhostBypass,
    distHasGmSelfElevate,
    hudScale150Proof,
    sceneAudit,
    zeroCheck,
    hasEszettInUI,
    wave18Persist,
    wave19Systems,
    errors: { consoleErrors, pageErrors, prodErrors },
  };

  const outJson = path.join(ROOT, "qa_wave22_telemetry.json");
  fs.writeFileSync(outJson, JSON.stringify(telemetry, null, 2) + "\n");
  console.log("=== WAVE 22 QA SUMMARY ===");
  console.log(JSON.stringify({
    wave22Pass, modelsOk, maxDC, maxTris, budgetViolations,
    prodQaHookType: prodQaHookProof.qaHookType,
    distHasQaHookAssign, distHasLocalhostBypass, distHasGmSelfElevate,
    hudScale150: { cssScale: hudScale150Proof.cssScale, overlaps: hudScale150Proof.overlaps, clips: hudScale150Proof.clips, eventNotClipped: hudScale150Proof.eventNotClipped },
    transmissionCount: sceneAudit.transmissionCount,
    zeroCheck, hasEszettInUI,
    wave18PersistPass: Boolean(wave18Persist?.cratePersisted && wave18Persist?.staffModelsOk),
    wave19SystemsPass: Boolean(wave19Systems?.hasUgBlackout && wave19Systems?.hasFerrisFlare && !wave19Systems?.gmAuthorizedDefault),
    errorCounts: { console: consoleErrors.length, page: pageErrors.length, prod: prodErrors.length },
  }, null, 2));

  if (!wave22Pass) process.exitCode = 1;
} finally {
  devServer.kill("SIGTERM");
  prodServer.kill("SIGTERM");
}
