// Keyboard, virtual touch controls and gamepad input.
import { clamp } from '../utilities/math';

export type Action =
  | 'forward' | 'back' | 'left' | 'right' | 'handbrake'
  | 'realityNext' | 'realityPrev' | 'realityVoid' | 'camera' | 'reset'
  | 'map' | 'roadforge' | 'photo' | 'replay' | 'world' | 'pause' | 'garage';

export const DEFAULT_KEYMAP: Record<Action, string> = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  handbrake: 'Space',
  realityNext: 'KeyQ',
  realityPrev: 'KeyE',
  realityVoid: 'KeyX',
  camera: 'KeyC',
  reset: 'KeyR',
  map: 'KeyM',
  roadforge: 'KeyB',
  photo: 'KeyP',
  replay: 'KeyT',
  world: 'KeyF',
  pause: 'Escape',
  garage: 'KeyG',
};

export const ACTION_LABELS: Record<Action, string> = {
  forward: 'Accelerate', back: 'Brake / Reverse', left: 'Steer Left', right: 'Steer Right', handbrake: 'Handbrake',
  realityNext: 'Next Reality', realityPrev: 'Previous Reality', realityVoid: 'Void Reality', camera: 'Change Camera',
  reset: 'Reset Vehicle', map: 'World Map', roadforge: 'ROADFORGE', photo: 'Photo Mode', replay: 'Replay Theatre',
  world: 'World Controller', pause: 'Pause', garage: 'Garage',
};

export interface KeyRemap {
  keyMap: Record<Action, string>;
  steerSensitivity: number; // 0.5 .. 1.6
  controlSize: number; // 0.8 .. 1.35
  controlOpacity: number; // 0.35 .. 1
  steeringStyle: 'wheel' | 'buttons';
  touchControls: boolean;
}

export const DEFAULT_KEY_REMAP: KeyRemap = {
  keyMap: { ...DEFAULT_KEYMAP },
  steerSensitivity: 1,
  controlSize: 1,
  controlOpacity: 0.85,
  steeringStyle: 'wheel',
  touchControls: true,
};

export interface DriveOutput {
  throttle: number;
  steer: number;
  handbrake: boolean;
}

export interface JoystickState {
  x: number;
  y: number;
  active: boolean;
}

export class InputManager {
  enabled = true;
  drivingEnabled = true;
  virtual = { throttle: 0, brake: 0, steerWheel: 0, steerButtons: 0, handbrake: false };
  joystick: JoystickState = { x: 0, y: 0, active: false };
  remap: KeyRemap = { ...DEFAULT_KEY_REMAP, keyMap: { ...DEFAULT_KEYMAP } };
  private keys = new Set<string>();
  private queue: Action[] = [];
  private gamepadConnected = false;
  private prevButtons: boolean[] = [];
  private canvas: HTMLElement;
  private keyDownHandler: (e: KeyboardEvent) => void;
  private keyUpHandler: (e: KeyboardEvent) => void;
  private blurHandler: () => void;
  private onActionCb: ((a: Action) => void) | null = null;

  constructor(canvas: HTMLElement) {
    this.canvas = canvas;
    this.keyDownHandler = (e) => this.handleKeyDown(e);
    this.keyUpHandler = (e) => this.handleKeyUp(e);
    this.blurHandler = () => this.keys.clear();
    window.addEventListener('keydown', this.keyDownHandler);
    window.addEventListener('keyup', this.keyUpHandler);
    window.addEventListener('blur', this.blurHandler);
    window.addEventListener('gamepadconnected', () => {
      this.gamepadConnected = true;
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.gamepadConnected = false;
    });
  }

  onAction(cb: (a: Action) => void): void {
    this.onActionCb = cb;
  }

  private pushAction(a: Action): void {
    this.queue.push(a);
    this.onActionCb?.(a);
  }

  consumeActions(): Action[] {
    const q = this.queue;
    this.queue = [];
    return q;
  }

  private actionForCode(code: string): Action | null {
    for (const [action, key] of Object.entries(this.remap.keyMap) as [Action, string][]) {
      if (key === code) return action;
    }
    return null;
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) return;
    if (e.code === 'Escape') {
      // Always allow pause/back.
      if (!e.repeat) this.pushAction('pause');
      e.preventDefault();
      return;
    }
    const action = this.actionForCode(e.code);
    if (!action) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (!this.enabled) return;
    this.keys.add(e.code);
    if (!e.repeat) this.pushAction(action);
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
  }

  private pressed(action: Action): boolean {
    const code = this.remap.keyMap[action];
    return this.keys.has(code);
  }

  /** Direct edge trigger used by HUD buttons. */
  trigger(action: Action): void {
    this.pushAction(action);
  }

  resetKeys(): void {
    this.keys.clear();
    this.virtual.throttle = 0;
    this.virtual.brake = 0;
    this.virtual.steerWheel = 0;
    this.virtual.steerButtons = 0;
    this.virtual.handbrake = false;
  }

  /** Read the current drive input (keyboard + virtual + gamepad). */
  readDrive(now: number): DriveOutput & { lookX: number; lookY: number } {
    let throttle = 0;
    let steer = 0;
    let handbrake = false;
    let lookX = 0;
    let lookY = 0;

    if (this.enabled && this.drivingEnabled) {
      if (this.pressed('forward') || this.keys.has('ArrowUp')) throttle += 1;
      if (this.pressed('back') || this.keys.has('ArrowDown')) throttle -= 1;
      if (this.pressed('left') || this.keys.has('ArrowLeft')) steer += 1;
      if (this.pressed('right') || this.keys.has('ArrowRight')) steer -= 1;
      if (this.pressed('handbrake')) handbrake = true;

      throttle += this.virtual.throttle - this.virtual.brake;
      steer += this.virtual.steerWheel + this.virtual.steerButtons;
      if (this.virtual.handbrake) handbrake = true;

      // Gamepad.
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      let pad: Gamepad | null = null;
      for (const p of pads) {
        if (p && p.connected) {
          pad = p;
          break;
        }
      }
      if (pad) {
        const ax = pad.axes[0] ?? 0;
        const ay = pad.axes[1] ?? 0;
        const b = pad.buttons;
        const btn = (i: number) => !!b[i] && (b[i].pressed || b[i].value > 0.4);
        if (Math.abs(ax) > 0.12) steer -= ax; // stick right = steer right = negative
        if (Math.abs(ay) > 0.12) throttle -= ay;
        const rt = b[7]?.value ?? 0;
        const lt = b[6]?.value ?? 0;
        if (rt > 0.08) throttle += rt;
        if (lt > 0.08) throttle -= lt;
        if (btn(0) || btn(5)) handbrake = true;
        const rx = pad.axes[2] ?? 0;
        const ry = pad.axes[3] ?? 0;
        if (Math.abs(rx) > 0.15) lookX += rx * 14;
        if (Math.abs(ry) > 0.15) lookY += ry * 10;
        // Edge-triggered gamepad actions.
        const map: [number, Action][] = [
          [3, 'camera'], [2, 'realityNext'], [1, 'reset'], [9, 'pause'], [8, 'map'], [4, 'realityPrev'],
        ];
        for (const [idx, act] of map) {
          const down = btn(idx);
          if (down && !this.prevButtons[idx]) this.pushAction(act);
        }
        for (const [idx] of map) this.prevButtons[idx] = btn(idx);
      }
    }
    void now;
    const sens = this.remap.steerSensitivity;
    return {
      throttle: clamp(throttle, -1, 1),
      steer: clamp(steer * sens, -1, 1),
      handbrake,
      lookX,
      lookY,
    };
  }

  get element(): HTMLElement {
    return this.canvas;
  }

  isGamepadConnected(): boolean {
    return this.gamepadConnected;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.keyDownHandler);
    window.removeEventListener('keyup', this.keyUpHandler);
    window.removeEventListener('blur', this.blurHandler);
  }
}
