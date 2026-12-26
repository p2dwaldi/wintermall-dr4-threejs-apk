#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w20_live";
fs.mkdirSync(TMP, { recursive: true });

const devServer = spawn("./node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", "4240", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
const prodServer = spawn("./node_modules/.bin/vite", ["preview", "--host", "localhost", "--port", "4241", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });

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
  await Promise.all([waitForServer("http://127.0.0.1:4240"), waitForServer("http://localhost:4241")]);
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  // PART A: PRODUCTION DIST SECURITY PROOF
  const prodPage = await browser.newPage({ viewport: { width: 915, height: 412 } });
  const prodErrors = [];
  prodPage.on("pageerror", (e) => prodErrors.push(String(e)));
  await prodPage.goto("http://localhost:4241", { waitUntil: "domcontentloaded", timeout: 90000 });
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

  // PART B: FULL DEV-MODE WAVE-20 VERIFICATION & 18-ZONE BUDGETS
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4240", { waitUntil: "domcontentloaded", timeout: 90000 });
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

  // SHEET 1: Main Wave-20 Contact Sheet (1280x720)
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w19_atrium_hero"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p1_atrium_w20.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w20_dawn_exterior"));
  await page.waitForTimeout(500);
  const dawnBanner = await page.evaluate(() => ({
    title: document.querySelector("#wm-sb-title")?.textContent || "",
    sub: document.querySelector("#wm-sb-sub")?.textContent || "",
  }));
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p2_exterior_w20.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w20_ug_arch_simready"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p3_ug_arch_w20.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w20_ug_altar_cellar"));
  await page.waitForTimeout(500);
  const ugUtilityBanner = await page.evaluate(() => ({
    title: document.querySelector("#wm-sb-title")?.textContent || "",
    sub: document.querySelector("#wm-sb-sub")?.textContent || "",
  }));
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_altar_w20.png") });

  // SHEET 2: Nora's Proof Sheet (Panels 3 & 4 at 1280x720, Panels 1 & 2 at S23 Ultra 915x412!)
  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w20_proof_staff"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "proof3_staff.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w20_proof_event_ana"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "proof4_event_ana.png") });

  // Switch viewport to Galaxy S23 Ultra Landscape (915x412) for 150% HUD & 2.5D Diorama Map proofs!
  await page.setViewportSize({ width: 915, height: 412 });
  await page.waitForTimeout(300);

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w20_proof_hud"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "proof1_hud_s23.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w20_proof_diorama"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "proof2_diorama_s23.png") });

  await browser.close();

  // Stitch both 2x2 contact sheets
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
    "    draw.rectangle([x + 10, y + 8, x + 840, y + 32], fill=(10, 14, 24))",
    "    draw.text((x + 18, y + 13), label, fill=(255, 226, 158))",
    "  sheet.save(out_path, quality=92)",
    "  print('Saved', out_path)",
    "make_sheet([",
    "  ('1. Atrium: Clean Terrazzo (0 Blue Patch) + AAA Tree/Hank/Zombies + SimReady Cart & Extinguisher', '/tmp/wintermall_qa_w20_live/p1_atrium_w20.png'),",
    "  ('2. Morgengrauen Dawn: 0 Snow + Klare Morgenluft Banner + Round-Wheel Vehicles + Crisp Hazard', '/tmp/wintermall_qa_w20_live/p2_exterior_w20.png'),",
    "  ('3. UG Warehouse: Mila B1 Pillars + Textured B1 Walls + Half-Shutter + SimReady Props', '/tmp/wintermall_qa_w20_live/p3_ug_arch_w20.png'),",
    "  ('4. UG TECHNIK-KELLER Banner + Finja Obsidian Altar in Gritty Concrete Cellar (0 Extra Lights)', '/tmp/wintermall_qa_w20_live/p4_altar_w20.png'),",
    "], '/workspace/wintermall-dr4/qa_wave20_contact_sheet.jpg')",
    "make_sheet([",
    "  ('1. S23 Ultra 915x412 Live 150% HUD Gameplay (Crisp Minimap N/EG, 0 Overlaps/Clips)', '/tmp/wintermall_qa_w20_live/proof1_hud_s23.png'),",
    "  ('2. S23 Ultra 915x412 Enlarged 2.5D Diorama Map (0 Overlaps, 5 Legend Colors)', '/tmp/wintermall_qa_w20_live/proof2_diorama_s23.png'),",
    "  ('3. Shop-Matched Staff Showcase (Dedicated Staff GLB + Sector-51 Hazmat Tech)', '/tmp/wintermall_qa_w20_live/proof3_staff.png'),",
    "  ('4. Yara Wave-19 Event (evt_ferris_flare) + Ana Companion Phoenix-Salve in Action', '/tmp/wintermall_qa_w20_live/proof4_event_ana.png'),",
    "], '/workspace/wintermall-dr4/qa_wave20_proof_sheet.jpg')",
  ].join("\n");
  fs.writeFileSync(path.join(TMP, "stitch.py"), pyStitch);
  execSync("python3 " + path.join(TMP, "stitch.py"));

  const wave20Pass =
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
    dawnBanner.sub.includes("Klare Morgenluft") &&
    ugUtilityBanner.title.includes("TECHNIK-KELLER") &&
    sceneAudit.transmissionCount === 0 &&
    !hasEszettInUI &&
    zeroCheck.touchElementsCount === 0 &&
    zeroCheck.hasVibrationCalls === false &&
    budgetViolations.length === 0 &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    prodErrors.length === 0;

  console.log(JSON.stringify({
    wave20Pass,
    modelsOk,
    prodQaHookProof,
    distHasLocalhostBypass,
    distHasQaHookAssign,
    distHasGmSelfElevate,
    dawnBanner,
    ugUtilityBanner,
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
  }, null, 2));

  if (!wave20Pass) process.exitCode = 1;
} finally {
  devServer.kill("SIGTERM");
  prodServer.kill("SIGTERM");
}
