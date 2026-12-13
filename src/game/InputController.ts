import type { ControlSettings, VirtualAction } from './types';
import { DEFAULT_CONTROL_SETTINGS } from './chapters';

export interface FrameInputSnapshot {
  moveForward: number; // -1..1
  moveRight: number; // -1..1
  lookDx: number;
  lookDy: number;
  zoomDelta: number;

  // Held states
  boostHeld: boolean;
  reelHeld: boolean;
  leftHookHeld: boolean;
  rightHookHeld: boolean;
  slashHeld: boolean;

  // Edge-triggered one-frame presses
  jumpPressed: boolean;
  leftHookPressed: boolean;
  rightHookPressed: boolean;
  leftHookReleased: boolean;
  rightHookReleased: boolean;
  slashPressed: boolean;
  tabPressed: boolean;
  cycleLockPressed: boolean;
  reloadPressed: boolean;
  artilleryPressed: boolean;
  interactPressed: boolean;
  pausePressed: boolean;
  mutePressed: boolean;
  cameraPresetPressed: boolean;
  advanceDialoguePressed: boolean;
  qtePressed: boolean;
  spellSlotPressed: 1 | 2 | 3 | null;
  pointerLocked: boolean;
}

/**
 * Decoupled multi-modal input controller:
 * Keyboard + Pointer-Lock Mouse + Hover-Glide Fallback + Wheel + Touch Virtual Pad + Gamepad.
 * Guarantees zero stuck keys across blur/visibilitychange/pointerlock transitions.
 */
export class InputController {
  private readonly element: HTMLElement;
  private settings: ControlSettings = { ...DEFAULT_CONTROL_SETTINGS };
  private enabled = true;
  private pointerLocked = false;
  private allowHoverLook = false;
  private lastMouseX: number | null = null;
  private lastMouseY: number | null = null;
  private mouseDragLook = false;

  private readonly keysDown = new Set<string>();
  private readonly virtualHeld = new Set<VirtualAction>();
  private virtualStickX = 0;
  private virtualStickY = 0;

  // Accumulated per-frame deltas & edge latches
  private lookDx = 0;
  private lookDy = 0;
  private zoomDelta = 0;

  private leftMouseDown = false;
  private rightMouseDown = false;
  private prevLeftHookHeld = false;
  private prevRightHookHeld = false;

  // Edge press latches
  private jumpPressed = false;
  private leftHookPressed = false;
  private rightHookPressed = false;
  private leftHookReleased = false;
  private rightHookReleased = false;
  private slashPressed = false;
  private tabPressed = false;
  private cycleLockPressed = false;
  private reloadPressed = false;
  private artilleryPressed = false;
  private interactPressed = false;
  private pausePressed = false;
  private mutePressed = false;
  private cameraPresetPressed = false;
  private advanceDialoguePressed = false;
  private qtePressed = false;
  private spellSlotPressed: 1 | 2 | 3 | null = null;

  // Gamepad previous button bitmask for edge detection
  private prevPadButtons: boolean[] = [];

  private readonly cleanups: Array<() => void> = [];

  constructor(element: HTMLElement, settings?: Partial<ControlSettings>) {
    this.element = element;
    if (settings) {
      this.settings = { ...this.settings, ...settings };
    }
    this.attachListeners();
  }

  setSettings(settings: Partial<ControlSettings>): void {
    this.settings = { ...this.settings, ...settings };
  }

  getSettings(): Readonly<ControlSettings> {
    return this.settings;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.clearHeldStates();
    }
  }

  setAllowHoverLook(allow: boolean): void {
    this.allowHoverLook = allow;
  }

  isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  requestPointerLock(): void {
    if (typeof document === 'undefined') return;
    if (document.pointerLockElement === this.element) return;
    try {
      const result = this.element.requestPointerLock?.() as unknown as Promise<void> | undefined;
      if (result && typeof result.catch === 'function') {
        void result.catch(() => {
          // Pointer lock can reject in headless/iframe environments; hover-glide fallback handles it.
        });
      }
    } catch {
      // Ignore browser pointer-lock restrictions
    }
  }

  exitPointerLock(): void {
    if (typeof document === 'undefined') return;
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock?.();
      } catch {
        // Ignore
      }
    }
  }

  setVirtualStick(x: number, y: number): void {
    this.virtualStickX = Math.max(-1, Math.min(1, Number.isFinite(x) ? x : 0));
    this.virtualStickY = Math.max(-1, Math.min(1, Number.isFinite(y) ? y : 0));
  }

  addVirtualLookDelta(dx: number, dy: number): void {
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) return;
    this.lookDx += dx;
    this.lookDy += dy;
  }

  setVirtualAction(action: VirtualAction, active: boolean): void {
    const wasActive = this.virtualHeld.has(action);
    if (active) {
      this.virtualHeld.add(action);
      if (!wasActive) {
        this.latchVirtualPress(action);
      }
    } else {
      this.virtualHeld.delete(action);
      if (wasActive) {
        if (action === 'hookLeft') this.leftHookReleased = true;
        if (action === 'hookRight') this.rightHookReleased = true;
      }
    }
  }

  private latchVirtualPress(action: VirtualAction): void {
    switch (action) {
      case 'jump':
        this.jumpPressed = true;
        this.qtePressed = true;
        break;
      case 'slash':
        this.slashPressed = true;
        this.qtePressed = true;
        break;
      case 'hookLeft':
        this.leftHookPressed = true;
        break;
      case 'hookRight':
        this.rightHookPressed = true;
        break;
      case 'tab':
        this.tabPressed = true;
        break;
      case 'spell1':
        this.spellSlotPressed = 1;
        break;
      case 'spell2':
        this.spellSlotPressed = 2;
        break;
      case 'spell3':
        this.spellSlotPressed = 3;
        break;
      case 'artillery':
        this.artilleryPressed = true;
        break;
      case 'reload':
        this.reloadPressed = true;
        break;
      case 'interact':
        this.interactPressed = true;
        this.advanceDialoguePressed = true;
        this.qtePressed = true;
        break;
      default:
        break;
    }
  }

  clearHeldStates(): void {
    this.keysDown.clear();
    this.virtualHeld.clear();
    this.virtualStickX = 0;
    this.virtualStickY = 0;
    this.leftMouseDown = false;
    this.rightMouseDown = false;
    this.mouseDragLook = false;
    this.lastMouseX = null;
    this.lastMouseY = null;
    this.prevLeftHookHeld = false;
    this.prevRightHookHeld = false;
  }

  /**
   * Produces a clean per-frame input snapshot and resets one-shot edge latches & mouse deltas.
   */
  consumeFrameInput(dt: number): FrameInputSnapshot {
    const pad = this.pollGamepad(dt);

    // Keyboard movement axes
    const kFwd =
      (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp') ? 1 : 0) -
      (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown') ? 1 : 0);
    const kRight =
      (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight') ? 1 : 0) -
      (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft') ? 1 : 0);

    // Keyboard camera look fallback (Shift+Arrow or IJKL optional; keep arrows for movement + Q/E hooks)
    const moveForward = this.enabled
      ? Math.max(-1, Math.min(1, kFwd + this.virtualStickY + pad.moveForward))
      : 0;
    const moveRight = this.enabled
      ? Math.max(-1, Math.min(1, kRight + this.virtualStickX + pad.moveRight))
      : 0;

    const boostHeld =
      this.enabled &&
      (this.keysDown.has('ShiftLeft') ||
        this.keysDown.has('ShiftRight') ||
        this.virtualHeld.has('boost') ||
        pad.boostHeld);

    const reelHeld =
      this.enabled &&
      (this.keysDown.has('KeyF') ||
        this.rightMouseDown ||
        this.virtualHeld.has('reel') ||
        pad.reelHeld);

    const leftHookHeld =
      this.enabled &&
      (this.keysDown.has('KeyQ') || this.virtualHeld.has('hookLeft') || pad.leftHookHeld);
    const rightHookHeld =
      this.enabled &&
      (this.keysDown.has('KeyE') || this.virtualHeld.has('hookRight') || pad.rightHookHeld);

    const leftHookReleased =
      this.leftHookReleased || (this.prevLeftHookHeld && !leftHookHeld);
    const rightHookReleased =
      this.rightHookReleased || (this.prevRightHookHeld && !rightHookHeld);

    this.prevLeftHookHeld = leftHookHeld;
    this.prevRightHookHeld = rightHookHeld;

    const snapshot: FrameInputSnapshot = {
      moveForward,
      moveRight,
      lookDx: this.enabled ? this.lookDx + pad.lookDx : 0,
      lookDy: this.enabled ? this.lookDy + pad.lookDy : 0,
      zoomDelta: this.enabled ? this.zoomDelta : 0,

      boostHeld,
      reelHeld,
      leftHookHeld,
      rightHookHeld,
      slashHeld: this.enabled && (this.leftMouseDown || this.keysDown.has('KeyJ') || this.virtualHeld.has('slash')),

      jumpPressed: this.enabled && (this.jumpPressed || pad.jumpPressed),
      leftHookPressed: this.enabled && (this.leftHookPressed || pad.leftHookPressed),
      rightHookPressed: this.enabled && (this.rightHookPressed || pad.rightHookPressed),
      leftHookReleased: this.enabled && leftHookReleased,
      rightHookReleased: this.enabled && rightHookReleased,
      slashPressed: this.enabled && (this.slashPressed || pad.slashPressed),
      tabPressed: this.enabled && (this.tabPressed || pad.tabPressed),
      cycleLockPressed: this.enabled && this.cycleLockPressed,
      reloadPressed: this.enabled && (this.reloadPressed || pad.reloadPressed),
      artilleryPressed: this.enabled && (this.artilleryPressed || pad.artilleryPressed),
      interactPressed: this.interactPressed || pad.interactPressed,
      pausePressed: this.pausePressed || pad.pausePressed,
      mutePressed: this.mutePressed,
      cameraPresetPressed: this.cameraPresetPressed,
      advanceDialoguePressed: this.advanceDialoguePressed || pad.interactPressed,
      qtePressed: this.qtePressed || pad.slashPressed || pad.interactPressed,
      spellSlotPressed: this.enabled ? this.spellSlotPressed : null,
      pointerLocked: this.pointerLocked,
    };

    // Reset one-shot latches & frame deltas
    this.lookDx = 0;
    this.lookDy = 0;
    this.zoomDelta = 0;
    this.jumpPressed = false;
    this.leftHookPressed = false;
    this.rightHookPressed = false;
    this.leftHookReleased = false;
    this.rightHookReleased = false;
    this.slashPressed = false;
    this.tabPressed = false;
    this.cycleLockPressed = false;
    this.reloadPressed = false;
    this.artilleryPressed = false;
    this.interactPressed = false;
    this.pausePressed = false;
    this.mutePressed = false;
    this.cameraPresetPressed = false;
    this.advanceDialoguePressed = false;
    this.qtePressed = false;
    this.spellSlotPressed = null;

    return snapshot;
  }

  private pollGamepad(dt: number): {
    moveForward: number;
    moveRight: number;
    lookDx: number;
    lookDy: number;
    boostHeld: boolean;
    reelHeld: boolean;
    leftHookHeld: boolean;
    rightHookHeld: boolean;
    jumpPressed: boolean;
    leftHookPressed: boolean;
    rightHookPressed: boolean;
    slashPressed: boolean;
    tabPressed: boolean;
    reloadPressed: boolean;
    artilleryPressed: boolean;
    interactPressed: boolean;
    pausePressed: boolean;
  } {
    const empty = {
      moveForward: 0,
      moveRight: 0,
      lookDx: 0,
      lookDy: 0,
      boostHeld: false,
      reelHeld: false,
      leftHookHeld: false,
      rightHookHeld: false,
      jumpPressed: false,
      leftHookPressed: false,
      rightHookPressed: false,
      slashPressed: false,
      tabPressed: false,
      reloadPressed: false,
      artilleryPressed: false,
      interactPressed: false,
      pausePressed: false,
    };
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return empty;
    let pad: Gamepad | null = null;
    try {
      const pads = navigator.getGamepads();
      for (let i = 0; i < pads.length; i++) {
        if (pads[i]?.connected) {
          pad = pads[i];
          break;
        }
      }
    } catch {
      return empty;
    }
    if (!pad) return empty;

    const deadzone = (v: number): number => (Math.abs(v) < 0.16 ? 0 : v);
    const lx = deadzone(pad.axes[0] ?? 0);
    const ly = deadzone(pad.axes[1] ?? 0);
    const rx = deadzone(pad.axes[2] ?? 0);
    const ry = deadzone(pad.axes[3] ?? 0);

    const btn = (idx: number): boolean => Boolean(pad?.buttons[idx]?.pressed);
    const justPressed = (idx: number): boolean => btn(idx) && !this.prevPadButtons[idx];

    const res = {
      moveForward: -ly,
      moveRight: lx,
      lookDx: rx * dt * 620,
      lookDy: ry * dt * 480,
      boostHeld: btn(7), // RT
      reelHeld: btn(6), // LT
      leftHookHeld: btn(4), // LB
      rightHookHeld: btn(5), // RB
      jumpPressed: justPressed(0), // A
      leftHookPressed: justPressed(4),
      rightHookPressed: justPressed(5),
      slashPressed: justPressed(2), // X
      tabPressed: justPressed(11) || justPressed(10), // Stick click
      reloadPressed: justPressed(3), // Y
      artilleryPressed: justPressed(1), // B
      interactPressed: justPressed(0) || justPressed(1),
      pausePressed: justPressed(9), // Start
    };

    this.prevPadButtons = pad.buttons.map((b) => Boolean(b.pressed));
    return res;
  }

  private attachListeners(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const onKeyDown = (e: KeyboardEvent) => {
      // Do not hijack text inputs if any modal has focus
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      const code = e.code;
      const isRepeat = e.repeat || this.keysDown.has(code);
      this.keysDown.add(code);

      if (
        code === 'Tab' ||
        code === 'Space' ||
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight'
      ) {
        e.preventDefault();
      }

      if (isRepeat) return;

      switch (code) {
        case 'Space':
          this.jumpPressed = true;
          this.advanceDialoguePressed = true;
          this.qtePressed = true;
          break;
        case 'KeyQ':
          this.leftHookPressed = true;
          break;
        case 'KeyE':
          this.rightHookPressed = true;
          this.interactPressed = true;
          this.qtePressed = true;
          break;
        case 'KeyJ':
          this.slashPressed = true;
          this.qtePressed = true;
          break;
        case 'KeyF':
          this.qtePressed = true;
          break;
        case 'Tab':
          this.tabPressed = true;
          break;
        case 'KeyV':
          this.cycleLockPressed = true;
          break;
        case 'KeyR':
          this.reloadPressed = true;
          break;
        case 'KeyG':
          this.artilleryPressed = true;
          break;
        case 'KeyT':
        case 'Enter':
          this.advanceDialoguePressed = true;
          this.interactPressed = true;
          break;
        case 'Escape':
        case 'KeyP':
          this.pausePressed = true;
          break;
        case 'KeyM':
          this.mutePressed = true;
          break;
        case 'KeyC':
          this.cameraPresetPressed = true;
          break;
        case 'Digit1':
          this.spellSlotPressed = 1;
          break;
        case 'Digit2':
          this.spellSlotPressed = 2;
          break;
        case 'Digit3':
          this.spellSlotPressed = 3;
          break;
        default:
          break;
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      this.keysDown.delete(code);
      if (code === 'KeyQ') this.leftHookReleased = true;
      if (code === 'KeyE') this.rightHookReleased = true;
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.target !== this.element) return;
      if (e.button === 0) {
        this.leftMouseDown = true;
        this.slashPressed = true;
        this.advanceDialoguePressed = true;
        this.qtePressed = true;
        this.interactPressed = true;
      } else if (e.button === 2) {
        this.rightMouseDown = true;
        this.mouseDragLook = true;
      }
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 0) this.leftMouseDown = false;
      if (e.button === 2) {
        this.rightMouseDown = false;
        this.mouseDragLook = false;
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (this.pointerLocked) {
        this.lookDx += e.movementX;
        this.lookDy += e.movementY;
        return;
      }
      if (this.mouseDragLook || this.allowHoverLook) {
        if (this.lastMouseX !== null && this.lastMouseY !== null) {
          const dx = e.clientX - this.lastMouseX;
          const dy = e.clientY - this.lastMouseY;
          const mult = this.mouseDragLook ? 1.15 : 0.72;
          this.lookDx += dx * mult;
          this.lookDy += dy * mult;
        }
        this.lastMouseX = e.clientX;
        this.lastMouseY = e.clientY;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (e.target !== this.element) return;
      this.zoomDelta += Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY) * 0.01, 1.5);
    };

    const onContextMenu = (e: MouseEvent) => {
      if (e.target === this.element) {
        e.preventDefault();
      }
    };

    const onPointerLockChange = () => {
      this.pointerLocked = document.pointerLockElement === this.element;
      this.lastMouseX = null;
      this.lastMouseY = null;
    };

    const onBlur = () => {
      this.clearHeldStates();
    };

    const onVisibilityChange = () => {
      if (document.hidden) {
        this.clearHeldStates();
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('wheel', onWheel, { passive: true });
    this.element.addEventListener('contextmenu', onContextMenu);
    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);

    this.cleanups.push(
      () => window.removeEventListener('keydown', onKeyDown),
      () => window.removeEventListener('keyup', onKeyUp),
      () => window.removeEventListener('mousedown', onMouseDown),
      () => window.removeEventListener('mouseup', onMouseUp),
      () => window.removeEventListener('mousemove', onMouseMove),
      () => window.removeEventListener('wheel', onWheel),
      () => this.element.removeEventListener('contextmenu', onContextMenu),
      () => document.removeEventListener('pointerlockchange', onPointerLockChange),
      () => window.removeEventListener('blur', onBlur),
      () => document.removeEventListener('visibilitychange', onVisibilityChange),
    );
  }

  dispose(): void {
    this.clearHeldStates();
    for (let i = 0; i < this.cleanups.length; i++) {
      this.cleanups[i]();
    }
    this.cleanups.length = 0;
  }
}
