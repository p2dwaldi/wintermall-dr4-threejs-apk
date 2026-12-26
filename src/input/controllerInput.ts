import type { InputState } from "../types";

export const BRAND_FREE_CONTROLS = [
  { key: "[L-Stick]", action: "Bewegen" },
  { key: "[R-Stick]", action: "Kamera / Rad-Wahl" },
  { key: "[Leicht]/[Schwer]", action: "Angriff (Halten: Feuerwelle)" },
  { key: "[Rolle]/[Bestätigen]", action: "Ausweichen / Sprung" },
  { key: "[Bumper L/R]", action: "Waffenrad (Zeitlupe) / Nächste" },
  { key: "[Bumper L+R]", action: "360°-Kombo-Finisher (ab 10×)" },
  { key: "[Trigger L/R]", action: "Zielen / Schnellwurf" },
  { key: "[Steuerkreuz]", action: "2F-Karte / Raids" },
  { key: "[Menü]", action: "Pause & Optionen" },
] as const;

const DEADZONE = 0.18;
const GM_HOLD_SEC = 0.6;
const CHARGE_HOLD_SEC = 0.45;

function applyRadialDeadzone(x: number, y: number, dz: number): [number, number] {
  const len = Math.hypot(x, y);
  if (len < dz) return [0, 0];
  const scaled = Math.min(1, (len - dz) / (1 - dz));
  const inv = scaled / len;
  return [x * inv, y * inv];
}

function applyCameraCurve(v: number): number {
  const mag = Math.abs(v);
  if (mag < 0.001) return 0;
  return Math.sign(v) * Math.pow(mag, 1.6);
}

/**
 * 100% Zero-Touch, 100% Zero-Vibration, Brand-Free Controller + Desktop QA Keyboard Input.
 * Never calls vibrationActuator or registers touch listeners.
 */
export class ControllerInput {
  private keysDown = new Set<string>();
  private prevKeys = new Set<string>();
  private prevButtons: boolean[] = [];
  private prevStickDir = { up: false, down: false, left: false, right: false };
  private gmHoldTimer = 0;
  private gmTriggeredDuringHold = false;
  private heavyHoldTimer = 0;
  private heavyWasDown = false;
  private gamepadConnected = false;
  // Wave 36: Android Chrome Gamepad API guard — ignore uncalibrated right-stick axes stuck near ±1.0 until centered once
  private rightAxisArmed = new Map<number, boolean>();
  private lastPollMs = performance.now();

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space", "Tab"].includes(e.code)) {
      e.preventDefault();
    }
    this.keysDown.add(e.code);
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keysDown.delete(e.code);
  };

  private readonly onBlur = () => {
    this.keysDown.clear();
    this.gmHoldTimer = 0;
    this.heavyHoldTimer = 0;
    this.heavyWasDown = false;
  };

  private readonly onGamepadConnected = () => {
    this.gamepadConnected = true;
  };

  private readonly onGamepadDisconnected = () => {
    this.gamepadConnected = false;
  };

  constructor() {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("gamepadconnected", this.onGamepadConnected);
    window.addEventListener("gamepaddisconnected", this.onGamepadDisconnected);
  }

  public isGamepadConnected(): boolean {
    return this.gamepadConnected;
  }

  public poll(): InputState {
    const nowMs = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastPollMs) / 1000));
    this.lastPollMs = nowMs;

    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp: Gamepad | null = null;
    // Prefer standard-mapped gamepad first (Razer Kishi V2 / modern controllers)
    for (const p of pads) {
      if (p && p.connected && p.mapping === "standard") {
        gp = p;
        break;
      }
    }
    if (!gp) {
      for (const p of pads) {
        if (p && p.connected) {
          gp = p;
          break;
        }
      }
    }
    this.gamepadConnected = gp !== null;

    const btn = (i: number): boolean => (gp && gp.buttons[i] ? gp.buttons[i].pressed || gp.buttons[i].value > 0.5 : false);
    const btnPressed = (i: number): boolean => btn(i) && !this.prevButtons[i];
    const key = (code: string): boolean => this.keysDown.has(code);
    const keyPressed = (code: string): boolean => this.keysDown.has(code) && !this.prevKeys.has(code);

    // Wave 36: Radial analog deadzone (0.18) + Android Chrome non-standard/stuck-axis spin guard
    let [moveX, moveY] = gp ? applyRadialDeadzone(gp.axes[0] ?? 0, gp.axes[1] ?? 0, DEADZONE) : [0, 0];
    let rawAxis2 = 0;
    let rawAxis3 = 0;
    if (gp && gp.axes.length >= 4) {
      // On non-standard Android mappings, axes[2] is frequently a resting LT trigger (-1.0) which caused nonstop camera spin!
      const isStandard = gp.mapping === "standard";
      const ax2 = gp.axes[2] ?? 0;
      const ax3 = gp.axes[3] ?? 0;
      if (isStandard) {
        const armed = this.rightAxisArmed.get(gp.index) ?? false;
        if (armed) {
          rawAxis2 = ax2;
          rawAxis3 = ax3;
        } else if (Math.abs(ax2) < 0.45 && Math.abs(ax3) < 0.45) {
          this.rightAxisArmed.set(gp.index, true);
          rawAxis2 = ax2;
          rawAxis3 = ax3;
        }
      } else {
        // Non-standard fallback: only accept right-stick if axes[2]/axes[3] are NOT resting at ±1.0 trigger rail
        const armed = this.rightAxisArmed.get(gp.index) ?? false;
        if (armed && Math.abs(ax2) < 0.995) {
          rawAxis2 = ax2;
          rawAxis3 = ax3;
        } else if (Math.abs(ax2) < 0.35 && Math.abs(ax3) < 0.35) {
          this.rightAxisArmed.set(gp.index, true);
        }
      }
    }
    const [rawLookX, rawLookY] = applyRadialDeadzone(rawAxis2, rawAxis3, DEADZONE);
    let lookX = applyCameraCurve(rawLookX);
    let lookY = applyCameraCurve(rawLookY);

    if (key("KeyA")) moveX -= 1;
    if (key("KeyD")) moveX += 1;
    if (key("KeyW")) moveY -= 1;
    if (key("KeyS")) moveY += 1;
    if (key("ArrowLeft") || key("KeyQ")) lookX -= 0.85;
    if (key("ArrowRight") || key("KeyE")) lookX += 0.85;
    if (key("ArrowUp")) lookY -= 0.65;
    if (key("ArrowDown")) lookY += 0.65;

    const moveLen = Math.hypot(moveX, moveY);
    if (moveLen > 1) {
      moveX /= moveLen;
      moveY /= moveLen;
    }

    const stickUp = moveY < -0.55;
    const stickDown = moveY > 0.55;
    const stickLeft = moveX < -0.55;
    const stickRight = moveX > 0.55;

    // Shoulder buttons: LB(4), RB(5), LT(6), RT(7)
    const lb = btn(4);
    const rb = btn(5);
    const lt = btn(6);
    const rt = btn(7);
    const shoulderCount = (lb ? 1 : 0) + (rb ? 1 : 0) + (lt ? 1 : 0) + (rt ? 1 : 0);

    // STRICT GM-Lock trigger: ONLY 0.6s continuous hold of LB+RB+LT+RT (NO Select/Button 8, NO F9!)
    let gmTogglePressed = false;
    if (lb && rb && lt && rt) {
      this.gmHoldTimer += dt;
      if (this.gmHoldTimer >= GM_HOLD_SEC && !this.gmTriggeredDuringHold) {
        gmTogglePressed = true;
        this.gmTriggeredDuringHold = true;
      }
    } else {
      this.gmHoldTimer = 0;
      this.gmTriggeredDuringHold = false;
    }

    // Charged Heavy Attack (Y / KeyK): holding >= 0.45s and releasing launches Charged Fire Wave!
    const heavyDown = btn(3) || key("KeyK");
    let heavyAttackPressed = false;
    let chargedHeavyReleased = false;
    if (heavyDown) {
      this.heavyHoldTimer += dt;
      this.heavyWasDown = true;
    } else if (this.heavyWasDown) {
      if (this.heavyHoldTimer >= CHARGE_HOLD_SEC) {
        chargedHeavyReleased = true;
      } else {
        heavyAttackPressed = true;
      }
      this.heavyHoldTimer = 0;
      this.heavyWasDown = false;
    }
    const heavyHoldRatio = heavyDown ? Math.min(1, this.heavyHoldTimer / CHARGE_HOLD_SEC) : 0;

    // Suppress weaponWheel / aim / quickThrow while >= 2 shoulder buttons are held (so GM hold & LB+RB stay clean)
    const suppressSingleShoulder = shoulderCount >= 2;

    const state: InputState = {
      moveX,
      moveY,
      lookX,
      lookY,
      sprint: btn(10) || key("ShiftLeft") || key("ShiftRight"),
      aim: (!suppressSingleShoulder && lt) || key("KeyC"),
      lightAttackPressed: btnPressed(2) || keyPressed("KeyJ"),
      heavyAttackPressed,
      chargedHeavyReleased,
      heavyHoldRatio,
      dodgePressed: btnPressed(1) || keyPressed("KeyL"),
      jumpPressed: btnPressed(0) || keyPressed("Space"),
      weaponWheelHeld: (!suppressSingleShoulder && lb) || key("Tab"),
      quickThrowPressed: (!suppressSingleShoulder && btnPressed(7)) || keyPressed("KeyF"),
      specialPressed: (lb && btnPressed(5) && !lt && !rt) || keyPressed("KeyR"),
      mapTogglePressed: btnPressed(12) || keyPressed("KeyM"),
      raidTogglePressed: btnPressed(13) || keyPressed("KeyQ"),
      pauseTogglePressed: btnPressed(9) || keyPressed("Escape"),
      gmTogglePressed,
      menuUpPressed: btnPressed(12) || (stickUp && !this.prevStickDir.up) || keyPressed("ArrowUp") || keyPressed("KeyW"),
      menuDownPressed: btnPressed(13) || (stickDown && !this.prevStickDir.down) || keyPressed("ArrowDown") || keyPressed("KeyS"),
      menuLeftPressed: btnPressed(14) || (stickLeft && !this.prevStickDir.left) || keyPressed("ArrowLeft") || keyPressed("KeyA"),
      menuRightPressed: btnPressed(15) || (stickRight && !this.prevStickDir.right) || keyPressed("ArrowRight") || keyPressed("KeyD"),
      menuConfirmPressed: btnPressed(0) || keyPressed("Enter") || keyPressed("Space"),
      menuBackPressed: btnPressed(1) || keyPressed("Backspace") || keyPressed("Escape"),
      floorTogglePressed: btnPressed(3) || keyPressed("KeyG"),
      // Block RB weapon switch while LB is held!
      nextWeaponPressed: (!lb && btnPressed(5)) || keyPressed("BracketRight") || keyPressed("KeyE"),
      prevWeaponPressed: keyPressed("BracketLeft"),
      dpadLeftPressed: btnPressed(14) || keyPressed("Digit1"),
      dpadRightPressed: btnPressed(15) || keyPressed("Digit2"),
      useQuickItemPressed: btnPressed(11) || keyPressed("KeyH"),
      gamepadConnected: this.gamepadConnected,
      shoulderCount,
    };

    this.prevKeys = new Set(this.keysDown);
    this.prevButtons = gp ? gp.buttons.map(b => b.pressed || b.value > 0.5) : [];
    this.prevStickDir = { up: stickUp, down: stickDown, left: stickLeft, right: stickRight };

    return state;
  }

  public dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("gamepadconnected", this.onGamepadConnected);
    window.removeEventListener("gamepaddisconnected", this.onGamepadDisconnected);
  }
}
