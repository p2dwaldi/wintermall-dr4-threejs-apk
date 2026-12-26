#!/usr/bin/env node
import { chromium } from "playwright-core";
import { spawn, execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = "/workspace/wintermall-dr4";
const TMP = "/tmp/wintermall_qa_w19_live";
fs.mkdirSync(TMP, { recursive: true });

const devServer = spawn("./node_modules/.bin/vite", ["--host", "127.0.0.1", "--port", "4230", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });
const prodServer = spawn("./node_modules/.bin/vite", ["preview", "--host", "localhost", "--port", "4231", "--strictPort"], { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] });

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
  await Promise.all([waitForServer("http://127.0.0.1:4230"), waitForServer("http://localhost:4231")]);
  const browser = await chromium.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-webgl", "--ignore-gpu-blocklist"],
  });

  // PART A: PRODUCTION DIST SECURITY PROOF
  const prodPage = await browser.newPage({ viewport: { width: 915, height: 412 } });
  const prodErrors = [];
  prodPage.on("pageerror", (e) => prodErrors.push(String(e)));
  await prodPage.goto("http://localhost:4231", { waitUntil: "domcontentloaded", timeout: 90000 });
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

  // PART B: FULL DEV-MODE WAVE-19 VERIFICATION & 18-ZONE BUDGETS
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on("console", (msg) => { if (msg.type() === "error") consoleErrors.push(msg.text()); });
  page.on("pageerror", (err) => pageErrors.push(String(err)));

  await page.goto("http://127.0.0.1:4230", { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => Boolean(window.__WINTERMALL_QA__), null, { timeout: 90000 });
  const modelsOk = await page.evaluate(() => window.__WINTERMALL_QA__.waitReady());
  await page.waitForTimeout(2000);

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
    if (st2.drawCalls > 255 || st2.triangles > 145000) {
      budgetViolations.push({ zone: key, dc: st2.drawCalls, tris: st2.triangles });
    }
  }

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w19_atrium_hero"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p1_atrium_w19.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w19_dawn_exterior"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p2_exterior_w19.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w19_simready_props"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p3_simready_w19.png") });

  await page.evaluate(() => window.__WINTERMALL_QA__.setShowcaseAngle("w19_obsidian_altar"));
  await page.waitForTimeout(500);
  await page.screenshot({ timeout: 90000, path: path.join(TMP, "p4_altar_w19.png") });

  await browser.close();

  const pyStitch = [
    "from PIL import Image, ImageDraw",
    "panels = [",
    "  ('1. Atrium: AAA Tree + Terrazzo Marble + AAA Hank & Zombies (Clean Walkways)', '/tmp/wintermall_qa_w19_live/p1_atrium_w19.png'),",
    "  ('2. Dawn Exterior: Round-Wheel Snowplow & Sedans + Wet Asphalt + Mall Facade', '/tmp/wintermall_qa_w19_live/p2_exterior_w19.png'),",
    "  ('3. NVIDIA SimReady CC-BY-4.0 Props (Pallet Jack & Steel Drums in UG Warehouse)', '/tmp/wintermall_qa_w19_live/p3_simready_w19.png'),",
    "  ('4. Finja Obsidian Mirror Altar (Moon-Silver-Blue Rune Rim Boost, 0 PointLights)', '/tmp/wintermall_qa_w19_live/p4_altar_w19.png'),",
    "]",
    "W, H = 960, 540",
    "sheet = Image.new('RGB', (W * 2, H * 2), (10, 14, 22))",
    "draw = ImageDraw.Draw(sheet)",
    "for idx, (label, p) in enumerate(panels):",
    "  im = Image.open(p).convert('RGB').resize((W, H), Image.LANCZOS)",
    "  x = (idx % 2) * W",
    "  y = (idx // 2) * H",
    "  sheet.paste(im, (x, y))",
    "  draw.rectangle([x + 10, y + 8, x + 780, y + 32], fill=(10, 14, 24))",
    "  draw.text((x + 18, y + 13), label, fill=(255, 226, 158))",
    "sheet.save('/workspace/wintermall-dr4/qa_wave19_contact_sheet.jpg', quality=92)",
    "print('Saved qa_wave19_contact_sheet.jpg')",
  ].join("\n");
  fs.writeFileSync(path.join(TMP, "stitch.py"), pyStitch);
  execSync("python3 " + path.join(TMP, "stitch.py"));

  const wave19Pass =
    modelsOk === true &&
    prodQaHookProof.qaHookType === "undefined" &&
    !distHasLocalhostBypass &&
    !distHasQaHookAssign &&
    !distHasGmSelfElevate &&
    wave18Persist.cratePersisted === true &&
    wave18Persist.staffModelsOk === true &&
    wave19Systems.hasUgBlackout === true &&
    wave19Systems.hasFerrisFlare === true &&
    wave19Systems.fuseCount === 3 &&
    wave19Systems.flareCount === 1 &&
    wave19Systems.confettiVisible === true &&
    wave19Systems.gmAuthorizedDefault === false &&
    sceneAudit.transmissionCount === 0 &&
    zeroCheck.touchElementsCount === 0 &&
    zeroCheck.hasVibrationCalls === false &&
    zeroCheck.brandNamesInUI.length === 0 &&
    !hasEszettInUI &&
    maxDC <= 255 &&
    maxTris <= 145000 &&
    budgetViolations.length === 0 &&
    consoleErrors.length === 0 &&
    pageErrors.length === 0 &&
    prodErrors.length === 0;

  const summary = { wave19Pass, modelsOk, prodQaHookProof, distHasLocalhostBypass, distHasQaHookAssign, distHasGmSelfElevate, wave19Systems, wave18Persist, sceneAudit, zeroCheck, hasEszettInUI, maxDC, maxTris, budgetViolations, zoneBudgets, consoleErrors, pageErrors, prodErrors };
  fs.writeFileSync(path.join(ROOT, "qa_wave19_telemetry.json"), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  if (!wave19Pass) process.exitCode = 1;
} finally {
  devServer.kill("SIGTERM");
  prodServer.kill("SIGTERM");
}
