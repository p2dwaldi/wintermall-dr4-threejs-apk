import type { InputState } from "../types";

export const BRAND_FREE_CONTROLS = [
  { key: "L-Stick", action: "Bewegen" },
  { key: "R-Stick", action: "Kamera" },
  { key: "X / Y", action: "Leicht / Schwer" },
  { key: "B / A", action: "Ausweichen / Sprung" },
  { key: "LB / RB", action: "Waffenrad / Nächste" },
  { key: "LT / RT", action: "Zielen / Wurf" },
  { key: "D-Pad ↑/↓", action: "2F-Karte / Raids" },
  { key: "Start", action: "Pause & Optionen" },
] as const;

const DEADZONE = 0.18;

function applyDeadzone(v: number): number {
  if (Math.abs(v) < DEADZONE) return 0;
  return (v - Math.sign(v) * DEADZONE) / (1 - DEADZONE);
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
  private prevGmCombo = false;
  private gamepadConnected = false;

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
  };

  constructor() {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
  }

  public isGamepadConnected(): boolean {
    return this.gamepadConnected;
  }

  public poll(): InputState {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp: Gamepad | null = null;
    for (const p of pads) {
      if (p && p.connected) {
        gp = p;
        break;
      }
    }
    this.gamepadConnected = gp !== null;

    const btn = (i: number): boolean => (gp && gp.buttons[i] ? gp.buttons[i].pressed || gp.buttons[i].value > 0.5 : false);
    const btnPressed = (i: number): boolean => btn(i) && !this.prevButtons[i];
    const key = (code: string): boolean => this.keysDown.has(code);
    const keyPressed = (code: string): boolean => this.keysDown.has(code) && !this.prevKeys.has(code);

    // Axes
    let moveX = gp ? applyDeadzone(gp.axes[0] ?? 0) : 0;
    let moveY = gp ? applyDeadzone(gp.axes[1] ?? 0) : 0;
    let lookX = gp ? applyDeadzone(gp.axes[2] ?? 0) : 0;
    let lookY = gp ? applyDeadzone(gp.axes[3] ?? 0) : 0;

    if (key("KeyA")) moveX -= 1;
    if (key("KeyD")) moveX += 1;
    if (key("KeyW")) moveY -= 1;
    if (key("KeyS")) moveY += 1;
    if (key("ArrowLeft")) lookX -= 0.85;
    if (key("ArrowRight")) lookX += 0.85;
    if (key("ArrowUp")) lookY -= 0.65;
    if (key("ArrowDown")) lookY += 0.65;

    const moveLen = Math.hypot(moveX, moveY);
    if (moveLen > 1) {
      moveX /= moveLen;
      moveY /= moveLen;
    }

    // Stick edge-triggered menu navigation
    const stickUp = moveY < -0.55;
    const stickDown = moveY > 0.55;
    const stickLeft = moveX < -0.55;
    const stickRight = moveX > 0.55;

    // GM Combo: LB(4) + RB(5) + LT(6) + RT(7) held together OR Select/Back(8) OR F9
    const gmComboNow = btn(4) && btn(5) && btn(6) && btn(7);
    const gmTogglePressed = (gmComboNow && !this.prevGmCombo) || btnPressed(8) || keyPressed("F9");

    const state: InputState = {
      moveX,
      moveY,
      lookX,
      lookY,
      sprint: btn(10) || key("ShiftLeft") || key("ShiftRight"),
      aim: btn(6) || key("KeyC"),
      lightAttackPressed: btnPressed(2) || keyPressed("KeyJ"),
      heavyAttackPressed: btnPressed(3) || keyPressed("KeyK"),
      dodgePressed: btnPressed(1) || keyPressed("KeyL"),
      jumpPressed: btnPressed(0) || keyPressed("Space"),
      weaponWheelHeld: btn(4) || key("Tab"),
      quickThrowPressed: btnPressed(7) || keyPressed("KeyF"),
      specialPressed: (btn(4) && btnPressed(5)) || keyPressed("KeyR"),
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
      nextWeaponPressed: btnPressed(5) || btnPressed(15) || keyPressed("BracketRight") || keyPressed("KeyE"),
      prevWeaponPressed: btnPressed(14) || keyPressed("BracketLeft"),
    };

    // Snapshot previous frame states
    this.prevKeys = new Set(this.keysDown);
    this.prevButtons = gp ? gp.buttons.map(b => b.pressed || b.value > 0.5) : [];
    this.prevStickDir = { up: stickUp, down: stickDown, left: stickLeft, right: stickRight };
    this.prevGmCombo = gmComboNow;

    return state;
  }

  public dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
  }
}
