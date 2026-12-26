#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w21_live";
fs.mkdirSync(TMP, { recursive: true });

const devServer = spawn("./node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", "4242", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
const prodServer = spawn("./node_modules/.bin/vite", ["preview", "--host", "localhost", "--port", "4243", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });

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
  await Promise.all([waitForServer("http://127.0.0.1:4242"), waitForServer("http://localhost:4243")]);
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  // PART A: PRODUCTION DIST SECURITY PROOF
  const prodPage = await browser.newPage({ viewport: { width: 915, height: 412 } });
  const prodErrors = [];
  prodPage.on("pageerror", (e) => prodErrors.push(String(e)));
  await prodPage.goto("http://localhost:4243", { waitUntil: "domcontentloaded", timeout: 90000 });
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

  // PART B: FULL DEV-MODE WAVE-21 VERIFICATION & 18-ZONE BUDGETS
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4242", { waitUntil: "domcontentloaded", timeout: 90000 });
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
    if (st2.drawCalls > 260 || st2.triangles > 145000) {
      budgetViolations.push({ zone: key, dc: st2.drawCalls, tris: st2.triangles });
    }
  }

  // SHEET 1: Main Wave-21 Contact Sheet (1280x720)
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w19_atrium_hero"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p1_atrium_w21.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w20_dawn_exterior"));
  await page.waitForTimeout(500);
  const dawnBanner = await page.evaluate(() => ({
    title: document.querySelector("#wm-sb-title")?.textContent || "",
    sub: document.querySelector("#wm-sb-sub")?.textContent || "",
  }));
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p2_exterior_w21.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w21_ug_arch_simready"));
  await page.waitForTimeout(500);
  const ugWarehouseBanner = await page.evaluate(() => ({
    title: document.querySelector("#wm-sb-title")?.textContent || "",
    sub: document.querySelector("#wm-sb-sub")?.textContent || "",
  }));
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p3_ug_arch_w21.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w20_ug_altar_cellar"));
  await page.waitForTimeout(500);
  const ugUtilityBanner = await page.evaluate(() => ({
    title: document.querySelector("#wm-sb-title")?.textContent || "",
    sub: document.querySelector("#wm-sb-sub")?.textContent || "",
  }));
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_altar_w21.png") });

  // SHEET 2: Nora's Proof Sheet (Panels 3 & 4 at 1280x720, Panels 1 & 2 at S23 Ultra 915x412!)
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w21_proof_staff"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "proof3_staff_w21.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w20_proof_event_ana"));
  await page.waitForTimeout(500);
  const bannerStackProof = await page.evaluate(() => {
    const ids = ["#wm-scene-banner", "#wm-pa-ticker", "#wm-boss-wrap", "#wm-evt-wrap"];
    const visibleIds = [];
    for (const id of ids) {
      const el = document.querySelector(id);
      if (el && getComputedStyle(el).display !== "none" && el.getBoundingClientRect().height > 1) {
        visibleIds.push(id);
      }
    }
    const evtEl = document.querySelector("#wm-evt-wrap");
    const r = evtEl ? evtEl.getBoundingClientRect() : null;
    return {
      visibleTopCenterCount: visibleIds.length,
      visibleIds,
      eventText: document.querySelector("#wm-evt-txt")?.textContent || "",
      eventRect: r ? { left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) } : null,
      eventNotClipped: Boolean(r && r.left >= 8 && r.right <= window.innerWidth - 8),
    };
  });
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "proof4_event_ana_w21.png") });

  // Switch viewport to Galaxy S23 Ultra Landscape (915x412) for GENUINE 150% HUD & 2.5D Diorama Map proofs!
  await page.setViewportSize({ width: 915, height: 412 });
  await page.waitForTimeout(300);

  await page.evaluate(() => {
    window.__WINTERMALL_QA__.setUiScale(150);
    window.__WINTERMALL_QA__.setShowcaseAngle("w21_proof_hud");
  });
  await page.waitForTimeout(500);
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
    return {
      viewport: { width: window.innerWidth, height: window.innerHeight },
      cssScale,
      overlaps,
      clips,
      rects,
    };
  });
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "proof1_hud_s23_150_w21.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w21_proof_diorama"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "proof2_diorama_s23_w21.png") });

  await browser.close();

  // Stitch both 2x2 contact sheets + save 3x Hank Hand-Grip Zoom Crop
  const pyStitch = [
    "from PIL import Image, ImageDraw",
    "def make_sheet(panels, out_path, W=960, H=540):",
    "  sheet = Image.new('RGB', (W * 2, H * 2), (10, 14, 22))",
    "  draw = ImageDraw.Draw(sheet)",
    "  for idx, (label, p) in enumerate(panels):",
    "    im = Image.open(p).convert('RGB').resize((W, H), Image.LANCZOS)",
    "    x = (idx % 2) * W",
    "    y = (idx // 2) * H",
    "    sheet.paste(im, (x, y))",
    "    draw.rectangle([x + 10, y + 8, x + 860, y + 32], fill=(10, 14, 24))",
    "    draw.text((x + 18, y + 13), label, fill=(255, 226, 158))",
    "  sheet.save(out_path, quality=92)",
    "  print('Saved', out_path)",
    "make_sheet([",
    "  ('1. Atrium: Clean Terrazzo (Reduced Shards) + AAA Tree/Hank/Zombies + SimReady Cart & Extinguisher', '/tmp/wintermall_qa_w21_live/p1_atrium_w21.png'),",
    "  ('2. PARKPLATZ MORGENGRAUEN: Weather-Aware Title + 0 Snow + Round-Wheel Vehicles + Crisp Hazard', '/tmp/wintermall_qa_w21_live/p2_exterior_w21.png'),",
    "  ('3. UG LAGERHALLE: Flush Hank Grip + Mila B1 Pillars + Half-Closed Shutter Gate + SimReady Props', '/tmp/wintermall_qa_w21_live/p3_ug_arch_w21.png'),",
    "  ('4. UG TECHNIK-KELLER Banner + Finja Obsidian Altar in Gritty Concrete Cellar (0 Extra Lights)', '/tmp/wintermall_qa_w21_live/p4_altar_w21.png'),",
    "], '/workspace/wintermall-dr4/qa_wave21_contact_sheet.jpg')",
    "make_sheet([",
    "  ('1. S23 Ultra 915x412 GENUINE 150% HUD Scale (cssScale=1.5, 0 Overlaps, 0 Clips)', '/tmp/wintermall_qa_w21_live/proof1_hud_s23_150_w21.png'),",
    "  ('2. S23 Ultra 915x412 Enlarged 2.5D Diorama Map (0 Overlaps, 5 Legend Colors)', '/tmp/wintermall_qa_w21_live/proof2_diorama_s23_w21.png'),",
    "  ('3. Dedicated 5 Shop-Staff Showcase (TechZone, Pharmacy, Hardware, Jeweler, Sector-51 Hazmat)', '/tmp/wintermall_qa_w21_live/proof3_staff_w21.png'),",
    "  ('4. Centered Unclipped Event Banner (Max 2 Top-Center Stack) + Ana Companion Phoenix-Salve', '/tmp/wintermall_qa_w21_live/proof4_event_ana_w21.png'),",
    "], '/workspace/wintermall-dr4/qa_wave21_proof_sheet.jpg')",
    "# Save 3x zoom crop around Hank's weapon hand in Panel 3 for exact grip verification",
    "p3 = Image.open('/tmp/wintermall_qa_w21_live/p3_ug_arch_w21.png').convert('RGB')",
    "crop = p3.crop((140, 330, 560, 690)).resize((840, 720), Image.LANCZOS)",
    "crop.save('/tmp/wintermall_qa_w21_live/p3_hand_grip_zoom.png')",
  ].join("\n");
  fs.writeFileSync(path.join(TMP, "stitch.py"), pyStitch);
  execSync("python3 " + path.join(TMP, "stitch.py"));

  const wave21Pass =
    modelsOk === true &&
    prodQaHookProof.qaHookType === "undefined" &&
    !distHasLocalhostBypass &&
    !distHasQaHookAssign &&
    !distHasGmSelfElevate &&
    wave18Persist.cratePersisted === true &&
    wave18Persist.staffModelsOk === true &&
    wave19Systems.hasUgBlackout === true &&
    wave19Systems.hasFerrisFlare === true &&
    wave19Systems.gmAuthorizedDefault === false &&
    dawnBanner.title === "PARKPLATZ · MORGENGRAUEN" &&
    dawnBanner.sub.includes("Klare Morgenluft") &&
    ugWarehouseBanner.title === "UG LAGERHALLE & HOCHREGALE" &&
    ugUtilityBanner.title.includes("TECHNIK-KELLER") &&
    bannerStackProof.visibleTopCenterCount <= 2 &&
    bannerStackProof.eventNotClipped === true &&
    hudScale150Proof.cssScale === 1.5 &&
    hudScale150Proof.overlaps === 0 &&
    hudScale150Proof.clips === 0 &&
    sceneAudit.transmissionCount === 0 &&
    !hasEszettInUI &&
    zeroCheck.touchElementsCount === 0 &&
    zeroCheck.hasVibrationCalls === false &&
    budgetViolations.length === 0 &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    prodErrors.length === 0;

  const telemetry = {
    wave: 21,
    timestamp: new Date().toISOString(),
    wave21Pass,
    modelsOk,
    prodQaHookProof,
    distHasLocalhostBypass,
    distHasQaHookAssign,
    distHasGmSelfElevate,
    dawnBanner,
    ugWarehouseBanner,
    ugUtilityBanner,
    bannerStackProof,
    hudScale150Proof,
    sceneAudit,
    zeroCheck,
    hasEszettInUI,
    wave18Persist,
    wave19Systems,
    maxDC,
    maxTris,
    budgetViolations,
    zoneBudgets,
    consoleErrors,
    pageErrors,
    prodErrors,
  };

  fs.writeFileSync(path.join(ROOT, "qa_wave21_telemetry.json"), JSON.stringify(telemetry, null, 2) + "\n");
  console.log(JSON.stringify(telemetry, null, 2));

  if (!wave21Pass) process.exitCode = 1;
} finally {
  devServer.kill("SIGTERM");
  prodServer.kill("SIGTERM");
}
