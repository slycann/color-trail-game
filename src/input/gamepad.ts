// Xbox (and other "standard" layout) controllers through the browser's Gamepad API.
// The reader is pure: feed it gamepad snapshots each frame and it returns intents,
// so tests can drive it with fake pads.

import type { Intent } from './types';

/** The parts of the browser's Gamepad object we use. */
export interface PadLike {
  index: number;
  connected: boolean;
  buttons: readonly { pressed: boolean }[];
  axes: readonly number[];
}

// Standard mapping button indexes.
export const BTN = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, VIEW: 8, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;

const STICK_ON = 0.6; // flick past this to move
const STICK_OFF = 0.3; // must come back inside this before the next flick counts

export class GamepadReader {
  private prev = new Map<number, boolean[]>();
  private stickArmed = new Map<number, boolean>();

  update(pads: readonly (PadLike | null)[]): Intent[] {
    const out: Intent[] = [];
    for (const pad of pads) {
      if (!pad || !pad.connected) continue;
      const prev = this.prev.get(pad.index) ?? [];
      const now = pad.buttons.map((b) => b.pressed);
      const pressed = (i: number) => !!now[i] && !prev[i];

      if (pressed(BTN.LEFT) || pressed(BTN.LB)) out.push({ kind: 'step', dir: -1 });
      if (pressed(BTN.RIGHT) || pressed(BTN.RB)) out.push({ kind: 'step', dir: 1 });
      if (pressed(BTN.A)) out.push({ kind: 'confirm' });
      if (pressed(BTN.Y) || pressed(BTN.UP)) out.push({ kind: 'jump' });
      if (pressed(BTN.DOWN)) out.push({ kind: 'down' });
      if (pressed(BTN.MENU)) out.push({ kind: 'pause' });
      if (pressed(BTN.B)) out.push({ kind: 'back' });

      const x = pad.axes[0] ?? 0;
      const armed = this.stickArmed.get(pad.index) ?? true;
      if (armed && Math.abs(x) >= STICK_ON) {
        out.push({ kind: 'step', dir: x < 0 ? -1 : 1 });
        this.stickArmed.set(pad.index, false);
      } else if (!armed && Math.abs(x) <= STICK_OFF) {
        this.stickArmed.set(pad.index, true);
      }

      this.prev.set(pad.index, now);
    }
    return out;
  }
}

/** Short rumble on every connected pad that supports it (Chrome; Safari support varies). */
export function rumble(strong = 0.8, weak = 0.5, ms = 180): void {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
  for (const pad of navigator.getGamepads()) {
    const act = (pad as (Gamepad & { vibrationActuator?: { playEffect?: (t: string, p: object) => Promise<unknown> } }) | null)?.vibrationActuator;
    act?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak })?.catch(() => {});
  }
}
