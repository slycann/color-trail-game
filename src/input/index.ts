// Turns on the chosen control scheme. Keyboard and controller always work as a backup;
// mouse and touch steering only when picked, so a stray hand doesn't move the ball.

import { GamepadReader, type PadLike } from './gamepad';
import type { ControlMode, Intent, IntentSink } from './types';

export class InputHub {
  mode: ControlMode = 'keyboard';
  /** Steering by mouse/touch only while a run is being played (menus use normal clicks). */
  steering = false;
  onGamepadChange: (connected: boolean) => void = () => {};
  private reader = new GamepadReader();
  private lastMouseLane = -1;
  private touches = new Map<number, { x: number; anchorX: number }>();

  constructor(private sink: IntentSink, surface: HTMLElement) {
    window.addEventListener('keydown', (e) => this.onKey(e));
    surface.addEventListener('pointermove', (e) => this.onPointerMove(e));
    surface.addEventListener('pointerdown', (e) => this.onPointerDown(e));
    surface.addEventListener('pointerup', (e) => this.touches.delete(e.pointerId));
    surface.addEventListener('pointercancel', (e) => this.touches.delete(e.pointerId));
    window.addEventListener('gamepadconnected', () => this.onGamepadChange(true));
    window.addEventListener('gamepaddisconnected', () => this.onGamepadChange(this.gamepadConnected()));
  }

  gamepadConnected(): boolean {
    return !!navigator.getGamepads?.().some((p) => p && p.connected);
  }

  /** Call once per frame. */
  poll(): void {
    const pads = (navigator.getGamepads?.() ?? []) as readonly (PadLike | null)[];
    for (const intent of this.reader.update(pads)) this.sink(intent);
  }

  resetSteering(): void {
    this.lastMouseLane = -1;
    this.touches.clear();
  }

  private emit(i: Intent): void {
    this.sink(i);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    let handled = true;
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
      if (!e.repeat) this.emit({ kind: 'step', dir: -1 });
    } else if (k === 'ArrowRight' || k === 'd' || k === 'D') {
      if (!e.repeat) this.emit({ kind: 'step', dir: 1 });
    } else if (k === 'ArrowUp' || k === 'w' || k === 'W') {
      if (!e.repeat) this.emit({ kind: 'jump' });
    } else if (k === 'ArrowDown' || k === 's' || k === 'S') {
      if (!e.repeat) this.emit({ kind: 'down' });
    } else if (k === ' ' || k === 'Enter') {
      if (!e.repeat) this.emit({ kind: 'confirm' });
    } else if (k === 'Escape' || k === 'p' || k === 'P') {
      if (!e.repeat) this.emit({ kind: 'pause' });
    } else if (k === 'Backspace') {
      this.emit({ kind: 'back' });
    } else handled = false;
    // Let Enter/Space reach a focused button in menus; block page scrolling during play.
    if (handled && (this.steering || k.startsWith('Arrow'))) e.preventDefault();
  }

  private onPointerMove(e: PointerEvent): void {
    if (this.steering && this.mode === 'mouse' && e.pointerType === 'mouse') {
      const lane = mouseLane(e.clientX, window.innerWidth);
      if (lane !== this.lastMouseLane) {
        this.lastMouseLane = lane;
        this.emit({ kind: 'lane', lane });
      }
    }
    const t = this.touches.get(e.pointerId);
    if (t && this.steering && this.mode === 'touch') {
      // Dragging sideways keeps moving a lane per ~55px, so a swipe works too.
      const step = Math.max(45, window.innerWidth * 0.12);
      const dx = e.clientX - t.anchorX;
      if (Math.abs(dx) >= step) {
        this.emit({ kind: 'step', dir: dx < 0 ? -1 : 1 });
        t.anchorX += Math.sign(dx) * step;
      }
    }
  }

  private onPointerDown(e: PointerEvent): void {
    if (!this.steering) return;
    if (this.mode === 'touch' && e.pointerType !== 'mouse') {
      e.preventDefault();
      this.touches.set(e.pointerId, { x: e.clientX, anchorX: e.clientX });
      this.emit({ kind: 'step', dir: e.clientX < window.innerWidth / 2 ? -1 : 1 });
    } else if (this.mode === 'mouse' && e.pointerType === 'mouse') {
      const lane = mouseLane(e.clientX, window.innerWidth);
      if (lane !== this.lastMouseLane) {
        this.lastMouseLane = lane;
        this.emit({ kind: 'lane', lane });
      }
      // In mouse mode a click jumps.
      this.emit({ kind: 'jump' });
    }
  }
}

/** Mouse steering: the middle 70% of the screen split into thirds, so you don't have to reach the edges. */
export function mouseLane(x: number, width: number): number {
  const t = (x / width - 0.15) / 0.7;
  return Math.max(0, Math.min(2, Math.floor(t * 3)));
}
