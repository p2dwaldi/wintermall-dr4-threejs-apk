#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w15b_live";
fs.mkdirSync(TMP, { recursive: true });

const devServer = spawn("./node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", "4198", "--strictPort"], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"],
});
const prodServer = spawn("./node_modules/.bin/vite", ["preview", "--host", "localhost", "--port", "4199", "--strictPort"], {
  cwd: ROOT,
  stdio: ["ignore", "pipe", "pipe"],
});

async function waitForServer(url, timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try { const r = await fetch(url); if (r.ok) return; } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("Server did not start in time: " + url);
}

const consoleErrors = [];
const pageErrors = [];

try {
  await Promise.all([
    waitForServer("http://127.0.0.1:4198"),
    waitForServer("http://localhost:4199"),
  ]);

  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  // PART A: PRODUCTION DIST SECURITY PROOF (VETO #1: ZERO QA HOOK ON localhost)
  const prodPage = await browser.newPage({ viewport: { width: 915, height: 412 } });
  const prodErrors = [];
  prodPage.on("pageerror", (e) => prodErrors.push(String(e)));
  await prodPage.goto("http://localhost:4199", { waitUntil: "domcontentloaded", timeout: 90000 });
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

  // PART B: FULL DEV-MODE GAMEPLAY, 18-ZONE BUDGETS, HUD & VISUAL QA
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4198", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), { timeout: 90000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(600);

  const sceneAudit = await page.evaluate(() => window.__WINTERMALL_QA__.auditScene());
  const zeroCheck = await page.evaluate(() => window.__WINTERMALL_QA__.checkZeroTouchAndVibration());
  const saveAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testSaveRoundtrip());
  const wave15bAudit = await page.evaluate(() => window.__WINTERMALL_QA__.testWave15BSystems());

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
    await page.waitForTimeout(180);
    const st2 = await page.evaluate(() => window.__WINTERMALL_QA__.getStats());
    const key = fl === "OG1" ? z + "_OG1" : z;
    zoneBudgets[key] = { dc: st2.drawCalls, tris: st2.triangles };
    if (st2.drawCalls > maxDC) maxDC = st2.drawCalls;
    if (st2.triangles > maxTris) maxTris = st2.triangles;
    const dcLimit = key === "security_shelter" ? 260 : 280;
    const triLimit = key === "security_shelter" ? 145000 : 160000;
    if (st2.drawCalls > dcLimit || st2.triangles > triLimit) {
      budgetViolations.push({ zone: key, dc: st2.drawCalls, tris: st2.triangles, dcLimit, triLimit });
    }
  }

  // Panel 1: Dying-Light Safehouse (security_shelter) with warm+UV glow, 4 props & Ana
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("safehouse_w15b"));
  await page.waitForTimeout(450);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p1_safehouse_w15b.png") });

  // Panel 2: Finja Secret Altar der letzten Quittung in UG Cellar
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("finja_altar_w15b"));
  await page.waitForTimeout(450);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p2_finja_altar_w15b.png") });

  // Panel 3: Golden-Peach Morgengrauen Dawn Exterior
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("morgengrauen_w15b"));
  await page.waitForTimeout(450);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p3_morgengrauen_w15b.png") });

  // S23 Ultra 915x412 HUD Scale Audit @ 100 / 125 / 150%
  await page.setViewportSize({ width: 915, height: 412 });
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("safehouse_w15b"));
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

  // Panel 4: Crisp un-overlapped S23 Ultra 915x412 Diorama Map @ 150% HUD scale
  await page.evaluate(() => {
    window.__WINTERMALL_QA__.setUiScale(150);
    window.__WINTERMALL_QA__.openFullMap();
  });
  await page.waitForTimeout(300);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_map_s23_150_w15b.png") });

  await browser.close();

  const stitchPy = [
    "from PIL import Image, ImageDraw",
    "imgs = [",
    "  ('1. Dying-Light Safehouse (Warm + UV + 4 Props + Ana)', '/tmp/wintermall_qa_w15b_live/p1_safehouse_w15b.png'),",
    "  ('2. Finja Secret Easter Egg: Altar der letzten Quittung (UG)', '/tmp/wintermall_qa_w15b_live/p2_finja_altar_w15b.png'),",
    "  ('3. Morgengrauen Dawn Exterior (Post-Rest Weather)', '/tmp/wintermall_qa_w15b_live/p3_morgengrauen_w15b.png'),",
    "  ('4. S23 Ultra 915x412 Diorama Map (0 Overlaps) @ 150% HUD', '/tmp/wintermall_qa_w15b_live/p4_map_s23_150_w15b.png'),",
    "]",
    "W, H = 960, 540",
    "sheet = Image.new('RGB', (W * 2, H * 2), (10, 14, 22))",
    "draw = ImageDraw.Draw(sheet)",
    "for idx, (label, p) in enumerate(imgs):",
    "  im = Image.open(p).convert('RGB').resize((W, H), Image.LANCZOS)",
    "  x = (idx % 2) * W; y = (idx // 2) * H",
    "  sheet.paste(im, (x, y))",
    "  draw.rectangle([x + 8, y + 8, x + 560, y + 34], fill=(10, 14, 24))",
    "  draw.text((x + 16, y + 14), label, fill=(255, 214, 130))",
    "sheet.save('/workspace/wintermall-dr4/qa_wave15b_contact_sheet.jpg', quality=90)",
  ].join("\n");
  fs.writeFileSync(path.join(TMP, "stitch.py"), stitchPy);
  execSync("python3 " + path.join(TMP, "stitch.py"));

  const telemetry = {
    wave: "15B",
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
    saveAudit,
    wave15bAudit,
    maxDC,
    maxTris,
    budgetViolations,
    zoneBudgets,
    hudScaleMetrics,
    genuineScalingOk:
      hudScaleMetrics[100].cssScale < hudScaleMetrics[125].cssScale &&
      hudScaleMetrics[125].cssScale < hudScaleMetrics[150].cssScale &&
      hudScaleMetrics[100].overlaps === 0 &&
      hudScaleMetrics[125].overlaps === 0 &&
      hudScaleMetrics[150].overlaps === 0 &&
      hudScaleMetrics[150].clips === 0 &&
      !hudScaleMetrics[100].gpRibbonVisible,
    consoleErrors,
    pageErrors,
  };

  fs.writeFileSync(path.join(ROOT, "qa_wave15b_telemetry.json"), JSON.stringify(telemetry, null, 2));
  console.log(JSON.stringify(telemetry, null, 2));

  if (!telemetry.productionSecurityProof.pass) process.exit(2);
  if (budgetViolations.length > 0) process.exit(3);
  if (!telemetry.genuineScalingOk) process.exit(4);
  if (consoleErrors.length > 0 || pageErrors.length > 0) process.exit(5);
} finally {
  devServer.kill("SIGTERM");
  prodServer.kill("SIGTERM");
}
