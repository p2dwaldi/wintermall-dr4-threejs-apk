import type { CompletionTrackerSummary, InputState, MinigameId, PlayerProgress } from "../types";
import { FORBIDDEN_SHOPS, ARMOR_SETS } from "./forbiddenGearSystem";
import { COMBO_WEAPONS } from "../weapons/comboWeapons";

export interface MinigameOutcome {
  id: MinigameId;
  ppDelta: number;
  hpDelta: number;
  repairWeapon: boolean;
  spawnAlarmWave: boolean;
  medalId?: string;
  toast: string;
}

export const MINIGAME_MEDALS: Record<MinigameId, string> = {
  roulette: "medal_minigame_roulette",
  pinball: "medal_minigame_pinball",
  minigolf: "medal_minigame_minigolf",
  mower_challenge: "medal_minigame_mower",
};

/**
 * Fiona's Wintermall 100% Completion Tracker (HMAC-Save compatible via progress.medals).
 */
export function computeCompletionTracker(
  progress: PlayerProgress,
  ownedArmorCount: number
): CompletionTrackerSummary {
  const m = new Set(progress.medals);
  const shopsVisited = FORBIDDEN_SHOPS.filter((s) => m.has("shop_" + s.id)).length;
  const armorOwned = Math.min(ARMOR_SETS.length, ownedArmorCount);
  const eventIds = [
    "evt_ext_bio_checkpoint",
    "evt_ext_doomsday_bunker",
    "evt_ext_vault_heist",
    "evt_delivery_ramp_breach",
    "evt_ug_garage_blackout",
  ];
  const eventsDone = eventIds.filter((id) => m.has("event_" + id)).length;
  const minigamesDone = Object.values(MINIGAME_MEDALS).filter((id) => m.has(id)).length;
  const ugSecretFound = m.has("ug_secret_stash");

  const totalUnits = FORBIDDEN_SHOPS.length + ARMOR_SETS.length + eventIds.length + 4 + 1;
  const doneUnits = shopsVisited + armorOwned + eventsDone + minigamesDone + (ugSecretFound ? 1 : 0);
  const percent = Math.min(100, Math.round((doneUnits / totalUnits) * 100));

  return {
    shopsVisited,
    shopsTotal: FORBIDDEN_SHOPS.length,
    armorOwned,
    armorTotal: ARMOR_SETS.length,
    eventsDone,
    eventsTotal: eventIds.length,
    minigamesDone,
    minigamesTotal: 4,
    weaponsTotal: COMBO_WEAPONS.length,
    ugSecretFound,
    percent,
    mastered: percent >= 100 || m.has("medal_wintermall_100_master"),
  };
}

/**
 * 4 Playable Controller-Only Mall Minigames (Zero-Touch, Zero-Vibration, Zero-Eszett, Brand-Free).
 * Compact Zero-GC 480x220 Canvas overlay for Pinball & Minigolf; Powerbar Roulette; Live 30s Mower Challenge.
 */
export class MallMinigameSystem {
  public activeId: MinigameId | null = null;
  public mowerChallengeActive = false;
  public mowerTimeLeft = 0;
  public mowerKills = 0;

  private overlayEl: HTMLDivElement;
  private canvasEl: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private titleEl: HTMLDivElement;
  private statusEl: HTMLDivElement;
  private hintEl: HTMLDivElement;

  // Roulette state
  private rouletteAngle = 0;
  private rouletteSpinVel = 0;
  private rouletteSpinning = false;
  private roulettePower = 0.5;
  private roulettePowerDir = 1;
  private rouletteResolved = false;

  // Pinball state (Zero-GC scalar state)
  private pbTime = 20;
  private pbScore = 0;
  private pbBallX = 240;
  private pbBallY = 60;
  private pbVelX = 135;
  private pbVelY = 95;
  private pbLeftFlip = 0;
  private pbRightFlip = 0;
  private pbBumpers: [number, number, number][] = [
    [140, 72, 18],
    [240, 56, 20],
    [340, 72, 18],
  ];

  // Minigolf state (3 quick festive holes)
  private mgHole = 1;
  private mgStrokes = 0;
  private mgTotalStrokes = 0;
  private mgBallX = 72;
  private mgBallY = 110;
  private mgVelX = 0;
  private mgVelY = 0;
  private mgAimAngle = 0;
  private mgPower = 0.55;
  private mgPowerDir = 1;
  private mgHoleX = 410;
  private mgHoleY = 110;

  private openDebounce = 0;

  constructor(root: HTMLElement) {
    this.overlayEl = document.createElement("div");
    this.overlayEl.id = "wm-minigame-overlay";
    this.overlayEl.style.cssText = [
      "position:fixed",
      "inset:0",
      "display:none",
      "align-items:center",
      "justify-content:center",
      "background:rgba(8,11,18,0.72)",
      "z-index:48",
      "pointer-events:none",
      "font-family:system-ui,-apple-system,sans-serif",
      "color:#f8fafc",
    ].join(";");

    const card = document.createElement("div");
    card.style.cssText = [
      "width:min(520px,92vw)",
      "background:rgba(15,20,30,0.96)",
      "border:2px solid #c9a66b",
      "border-radius:12px",
      "padding:12px 14px",
      "box-shadow:0 18px 40px rgba(0,0,0,0.65)",
      "display:flex",
      "flex-direction:column",
      "gap:8px",
    ].join(";");

    this.titleEl = document.createElement("div");
    this.titleEl.style.cssText = "font-size:15px;font-weight:900;letter-spacing:0.04em;color:#ffd27d;display:flex;justify-content:space-between;";

    this.canvasEl = document.createElement("canvas");
    this.canvasEl.width = 480;
    this.canvasEl.height = 220;
    this.canvasEl.style.cssText = "width:100%;height:auto;max-height:220px;border-radius:8px;background:#0b1018;border:1px solid rgba(201,166,107,0.35);display:block;";
    this.ctx = this.canvasEl.getContext("2d")!;

    this.statusEl = document.createElement("div");
    this.statusEl.style.cssText = "font-size:12px;font-weight:700;color:#e2e8f0;min-height:18px;";

    this.hintEl = document.createElement("div");
    this.hintEl.style.cssText = "font-size:11px;color:#94a3b8;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px;";

    card.append(this.titleEl, this.canvasEl, this.statusEl, this.hintEl);
    this.overlayEl.appendChild(card);
    root.appendChild(this.overlayEl);
  }

  public isOverlayOpen(): boolean {
    return this.activeId !== null && this.activeId !== "mower_challenge";
  }

  public open(id: MinigameId): void {
    this.openDebounce = 0.2;
    if (id === "mower_challenge") {
      this.activeId = "mower_challenge";
      this.mowerChallengeActive = true;
      this.mowerTimeLeft = 30.0;
      this.mowerKills = 0;
      this.overlayEl.style.display = "none";
      return;
    }

    this.activeId = id;
    this.overlayEl.style.display = "flex";

    if (id === "roulette") {
      this.rouletteAngle = 0;
      this.rouletteSpinVel = 0;
      this.rouletteSpinning = false;
      this.roulettePower = 0.5;
      this.rouletteResolved = false;
      this.titleEl.textContent = "BLACKEST-FRIDAY ROULETTE · GLUECKSRAD";
      this.statusEl.textContent = "Dreh das Rad! Jackpot, Reparatur, Gluehwein oder Zombie-Alarm.";
      this.hintEl.innerHTML = "<span>[Bestaetigen] Rad drehen</span><span>[Zurueck] Schliessen</span>";
    } else if (id === "pinball") {
      this.pbTime = 20.0;
      this.pbScore = 0;
      this.pbBallX = 240;
      this.pbBallY = 44;
      this.pbVelX = 145;
      this.pbVelY = 95;
      this.pbLeftFlip = 0;
      this.pbRightFlip = 0;
      this.titleEl.textContent = "ARCADE-FLIPPER · FESTTAGS-HIGHSCORE";
      this.statusEl.textContent = "Zeit: 20.0s · Punkte: 0 · Ziel: 500+ fuer Medaille";
      this.hintEl.innerHTML = "<span>[Bumper L/R] Flipper</span><span>[Zurueck] Beenden</span>";
    } else if (id === "minigolf") {
      this.mgHole = 1;
      this.mgStrokes = 0;
      this.mgTotalStrokes = 0;
      this.setupMinigolfHole(1);
      this.titleEl.textContent = "WEIHNACHTS-MINIGOLF · 3 BAHNEN";
      this.statusEl.textContent = "Bahn 1/3 · Schlaege: 0 · Zuckerstangen-Tor anvisieren!";
      this.hintEl.innerHTML = "<span>[L-Stick] Zielen</span><span>[Bestaetigen]/[Trigger R] Abschlag</span><span>[Zurueck] Beenden</span>";
    }
    this.renderCanvas();
  }

  private setupMinigolfHole(hole: number): void {
    this.mgHole = hole;
    this.mgStrokes = 0;
    this.mgBallX = 64;
    this.mgBallY = hole === 2 ? 155 : hole === 3 ? 65 : 110;
    this.mgVelX = 0;
    this.mgVelY = 0;
    this.mgHoleX = 416;
    this.mgHoleY = hole === 2 ? 68 : hole === 3 ? 150 : 110;
    this.mgAimAngle = Math.atan2(this.mgHoleY - this.mgBallY, this.mgHoleX - this.mgBallX);
  }

  public close(): void {
    this.activeId = null;
    this.overlayEl.style.display = "none";
  }

  public recordMowerKill(count: number): void {
    if (this.mowerChallengeActive && count > 0) {
      this.mowerKills += count;
    }
  }

  public updateMowerChallenge(dt: number): MinigameOutcome | null {
    if (!this.mowerChallengeActive) return null;
    this.mowerTimeLeft = Math.max(0, this.mowerTimeLeft - dt);
    if (this.mowerTimeLeft <= 0) {
      this.mowerChallengeActive = false;
      if (this.activeId === "mower_challenge") this.activeId = null;
      const pp = 400 + this.mowerKills * 120;
      return {
        id: "mower_challenge",
        ppDelta: pp,
        hpDelta: 0,
        repairWeapon: false,
        spawnAlarmWave: false,
        medalId: MINIGAME_MEDALS.mower_challenge,
        toast: "Rasenmaeher-Challenge fertig! " + this.mowerKills + " Kills -> +" + pp + " PP!",
      };
    }
    return null;
  }

  public updateOverlay(dt: number, input: InputState): MinigameOutcome | null {
    if (!this.isOverlayOpen()) return null;
    if (this.openDebounce > 0) {
      this.openDebounce = Math.max(0, this.openDebounce - dt);
    }
    if (this.openDebounce <= 0 && (input.menuBackPressed || input.pauseTogglePressed)) {
      this.close();
      return null;
    }

    let outcome: MinigameOutcome | null = null;

    if (this.activeId === "roulette") {
      if (!this.rouletteSpinning && !this.rouletteResolved) {
        this.roulettePower += this.roulettePowerDir * dt * 1.15;
        if (this.roulettePower > 1) { this.roulettePower = 1; this.roulettePowerDir = -1; }
        if (this.roulettePower < 0.15) { this.roulettePower = 0.15; this.roulettePowerDir = 1; }
        if (this.openDebounce <= 0 && (input.menuConfirmPressed || input.jumpPressed)) {
          this.rouletteSpinning = true;
          this.rouletteSpinVel = 9.0 + this.roulettePower * 11.0;
          this.statusEl.textContent = "Rad dreht sich... Spannung!";
        }
      } else if (this.rouletteSpinning) {
        this.rouletteAngle += this.rouletteSpinVel * dt;
        this.rouletteSpinVel *= Math.exp(-1.45 * dt);
        if (this.rouletteSpinVel < 0.28) {
          this.rouletteSpinning = false;
          this.rouletteResolved = true;
          const seg = Math.floor((((this.rouletteAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 0.5)) % 4;
          if (seg === 0) {
            outcome = { id: "roulette", ppDelta: 1200, hpDelta: 0, repairWeapon: false, spawnAlarmWave: false, medalId: MINIGAME_MEDALS.roulette, toast: "ROULETTE JACKPOT! +1'200 PP!" };
          } else if (seg === 1) {
            outcome = { id: "roulette", ppDelta: 450, hpDelta: 0, repairWeapon: true, spawnAlarmWave: false, medalId: MINIGAME_MEDALS.roulette, toast: "ROULETTE: Waffe voll repariert & +450 PP!" };
          } else if (seg === 2) {
            outcome = { id: "roulette", ppDelta: 400, hpDelta: 50, repairWeapon: false, spawnAlarmWave: false, medalId: MINIGAME_MEDALS.roulette, toast: "ROULETTE: Heisser Gluehwein (+50 HP) & +400 PP!" };
          } else {
            outcome = { id: "roulette", ppDelta: 750, hpDelta: 0, repairWeapon: false, spawnAlarmWave: true, medalId: MINIGAME_MEDALS.roulette, toast: "ROULETTE ALARM! Bonus-Horde im Atrium (+750 PP)!" };
          }
          this.statusEl.textContent = outcome.toast;
          this.close();
        }
      }
    } else if (this.activeId === "pinball") {
      this.pbTime = Math.max(0, this.pbTime - dt);
      if (input.prevWeaponPressed || input.menuLeftPressed || input.moveX < -0.35) this.pbLeftFlip = 0.16;
      if (input.nextWeaponPressed || input.menuRightPressed || input.moveX > 0.35) this.pbRightFlip = 0.16;
      this.pbLeftFlip = Math.max(0, this.pbLeftFlip - dt);
      this.pbRightFlip = Math.max(0, this.pbRightFlip - dt);

      this.pbVelY += 260 * dt;
      this.pbBallX += this.pbVelX * dt;
      this.pbBallY += this.pbVelY * dt;

      if (this.pbBallX < 18) { this.pbBallX = 18; this.pbVelX = Math.abs(this.pbVelX) * 0.94; }
      if (this.pbBallX > 462) { this.pbBallX = 462; this.pbVelX = -Math.abs(this.pbVelX) * 0.94; }
      if (this.pbBallY < 18) { this.pbBallY = 18; this.pbVelY = Math.abs(this.pbVelY) * 0.94; }

      // Bumpers
      for (const [bx, by, br] of this.pbBumpers) {
        const dx = this.pbBallX - bx;
        const dy = this.pbBallY - by;
        const d = Math.hypot(dx, dy);
        if (d < br + 8) {
          const nx = dx / Math.max(d, 0.01);
          const ny = dy / Math.max(d, 0.01);
          this.pbBallX = bx + nx * (br + 8.5);
          this.pbBallY = by + ny * (br + 8.5);
          this.pbVelX = nx * 240;
          this.pbVelY = ny * 240;
          this.pbScore += 120;
        }
      }

      // Flippers at bottom (y ~ 188)
      if (this.pbBallY > 176 && this.pbBallY < 204) {
        if (this.pbBallX < 238 && this.pbLeftFlip > 0) {
          this.pbVelY = -285;
          this.pbVelX += 65;
          this.pbScore += 45;
        } else if (this.pbBallX >= 238 && this.pbRightFlip > 0) {
          this.pbVelY = -285;
          this.pbVelX -= 65;
          this.pbScore += 45;
        }
      }
      if (this.pbBallY > 214) {
        this.pbBallX = 240;
        this.pbBallY = 36;
        this.pbVelX = (this.pbScore % 2 === 0 ? 1 : -1) * 140;
        this.pbVelY = 80;
      }

      this.statusEl.textContent = "Zeit: " + this.pbTime.toFixed(1) + "s · Punkte: " + this.pbScore;
      if (this.pbTime <= 0) {
        const pp = 350 + Math.min(1200, Math.round(this.pbScore * 0.6));
        outcome = {
          id: "pinball",
          ppDelta: pp,
          hpDelta: 0,
          repairWeapon: false,
          spawnAlarmWave: false,
          medalId: MINIGAME_MEDALS.pinball,
          toast: "ARCADE-FLIPPER: " + this.pbScore + " Punkte -> +" + pp + " PP!",
        };
        this.close();
      }
    } else if (this.activeId === "minigolf") {
      const moving = Math.hypot(this.mgVelX, this.mgVelY) > 6;
      if (!moving) {
        this.mgAimAngle += input.moveX * 1.9 * dt;
        this.mgPower += this.mgPowerDir * dt * 0.9;
        if (this.mgPower > 1) { this.mgPower = 1; this.mgPowerDir = -1; }
        if (this.mgPower < 0.2) { this.mgPower = 0.2; this.mgPowerDir = 1; }
        if (this.openDebounce <= 0 && (input.menuConfirmPressed || input.jumpPressed || input.quickThrowPressed)) {
          const spd = 160 + this.mgPower * 290;
          this.mgVelX = Math.cos(this.mgAimAngle) * spd;
          this.mgVelY = Math.sin(this.mgAimAngle) * spd;
          this.mgStrokes++;
          this.mgTotalStrokes++;
        }
      } else {
        this.mgBallX += this.mgVelX * dt;
        this.mgBallY += this.mgVelY * dt;
        const damp = Math.exp(-1.75 * dt);
        this.mgVelX *= damp;
        this.mgVelY *= damp;
        if (this.mgBallX < 24) { this.mgBallX = 24; this.mgVelX = Math.abs(this.mgVelX) * 0.85; }
        if (this.mgBallX > 456) { this.mgBallX = 456; this.mgVelX = -Math.abs(this.mgVelX) * 0.85; }
        if (this.mgBallY < 24) { this.mgBallY = 24; this.mgVelY = Math.abs(this.mgVelY) * 0.85; }
        if (this.mgBallY > 196) { this.mgBallY = 196; this.mgVelY = -Math.abs(this.mgVelY) * 0.85; }

        // Check hole sink
        if (Math.hypot(this.mgBallX - this.mgHoleX, this.mgBallY - this.mgHoleY) < 16) {
          if (this.mgHole < 3) {
            this.setupMinigolfHole(this.mgHole + 1);
          } else {
            const pp = Math.max(400, 1400 - this.mgTotalStrokes * 90);
            outcome = {
              id: "minigolf",
              ppDelta: pp,
              hpDelta: 0,
              repairWeapon: false,
              spawnAlarmWave: false,
              medalId: MINIGAME_MEDALS.minigolf,
              toast: "WEIHNACHTS-MINIGOLF! 3 Bahnen in " + this.mgTotalStrokes + " Schlaegen -> +" + pp + " PP!",
            };
            this.close();
          }
        }
      }
      this.statusEl.textContent = "Bahn " + this.mgHole + "/3 · Schlaege: " + this.mgStrokes + " (Gesamt: " + this.mgTotalStrokes + ")";
    }

    if (this.isOverlayOpen()) this.renderCanvas();
    return outcome;
  }

  private renderCanvas(): void {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, 480, 220);
    ctx.fillStyle = "#0b111b";
    ctx.fillRect(0, 0, 480, 220);

    if (this.activeId === "roulette") {
      const cx = 180;
      const cy = 110;
      const r = 84;
      const cols = ["#c9a66b", "#3b82f6", "#22c55e", "#b91c1c"];
      const labels = ["JACKPOT", "REPARATUR", "GLUEHWEIN", "ALARM"];
      for (let i = 0; i < 4; i++) {
        const a0 = this.rouletteAngle + i * Math.PI * 0.5;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.arc(cx, cy, r, a0, a0 + Math.PI * 0.5);
        ctx.closePath();
        ctx.fillStyle = cols[i];
        ctx.fill();
        ctx.strokeStyle = "#0b111b";
        ctx.lineWidth = 3;
        ctx.stroke();

        const am = a0 + Math.PI * 0.25;
        ctx.fillStyle = "#ffffff";
        ctx.font = "800 11px system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(labels[i], cx + Math.cos(am) * 48, cy + Math.sin(am) * 48 + 4);
      }
      // Pointer triangle
      ctx.fillStyle = "#ffd27d";
      ctx.beginPath();
      ctx.moveTo(cx + r + 14, cy);
      ctx.lineTo(cx + r - 2, cy - 8);
      ctx.lineTo(cx + r - 2, cy + 8);
      ctx.closePath();
      ctx.fill();

      // Powerbar on right
      ctx.fillStyle = "#1e293b";
      ctx.fillRect(320, 46, 126, 22);
      ctx.fillStyle = "#ffd27d";
      ctx.fillRect(322, 48, Math.round(122 * this.roulettePower), 18);
      ctx.fillStyle = "#cbd5e1";
      ctx.font = "700 11px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("SCHWUNG-KRAFT", 320, 38);
      ctx.fillText("[Bestaetigen] DREHEN", 320, 96);
    } else if (this.activeId === "pinball") {
      // Festive table borders
      ctx.strokeStyle = "#a81c24";
      ctx.lineWidth = 4;
      ctx.strokeRect(10, 10, 460, 200);
      for (const [bx, by, br] of this.pbBumpers) {
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, Math.PI * 2);
        ctx.fillStyle = "#c9a66b";
        ctx.fill();
        ctx.strokeStyle = "#fff1cc";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      // Flippers
      ctx.strokeStyle = "#38bdf8";
      ctx.lineWidth = 8;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(130, 192);
      ctx.lineTo(222, this.pbLeftFlip > 0 ? 174 : 196);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(350, 192);
      ctx.lineTo(258, this.pbRightFlip > 0 ? 174 : 196);
      ctx.stroke();
      // Ball
      ctx.beginPath();
      ctx.arc(this.pbBallX, this.pbBallY, 7, 0, Math.PI * 2);
      ctx.fillStyle = "#f8fafc";
      ctx.fill();
    } else if (this.activeId === "minigolf") {
      // Green felt course
      ctx.fillStyle = "#14532d";
      ctx.fillRect(16, 16, 448, 188);
      ctx.strokeStyle = "#a81c24";
      ctx.lineWidth = 5;
      ctx.strokeRect(16, 16, 448, 188);
      // Candy-cane gate obstacle in middle
      ctx.fillStyle = "#f8fafc";
      ctx.fillRect(234, 16, 10, 58);
      ctx.fillRect(234, 146, 10, 58);
      // Hole + flag
      ctx.beginPath();
      ctx.arc(this.mgHoleX, this.mgHoleY, 11, 0, Math.PI * 2);
      ctx.fillStyle = "#090d14";
      ctx.fill();
      ctx.fillStyle = "#c9a66b";
      ctx.fillRect(this.mgHoleX - 1, this.mgHoleY - 26, 2, 26);
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(this.mgHoleX + 1, this.mgHoleY - 26, 16, 10);
      // Aim line
      if (Math.hypot(this.mgVelX, this.mgVelY) <= 6) {
        const len = 24 + this.mgPower * 58;
        ctx.strokeStyle = "#ffd27d";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(this.mgBallX, this.mgBallY);
        ctx.lineTo(this.mgBallX + Math.cos(this.mgAimAngle) * len, this.mgBallY + Math.sin(this.mgAimAngle) * len);
        ctx.stroke();
      }
      // Ball
      ctx.beginPath();
      ctx.arc(this.mgBallX, this.mgBallY, 6, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
    }
  }
}
