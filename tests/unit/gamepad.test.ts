import { describe, expect, it } from 'vitest';
import { BTN, GamepadReader, type PadLike } from '../../src/input/gamepad';

function pad(pressed: number[] = [], x = 0): PadLike {
  return { index: 0, connected: true, buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i) })), axes: [x, 0, 0, 0] };
}

describe('GamepadReader', () => {
  it('D-pad and bumpers move one lane per press, not per frame held', () => {
    const r = new GamepadReader();
    expect(r.update([pad([BTN.LEFT])])).toEqual([{ kind: 'step', dir: -1 }]);
    expect(r.update([pad([BTN.LEFT])])).toEqual([]);
    expect(r.update([pad([])])).toEqual([]);
    expect(r.update([pad([BTN.RB])])).toEqual([{ kind: 'step', dir: 1 }]);
    expect(r.update([pad([BTN.RB, BTN.LB])])).toEqual([{ kind: 'step', dir: -1 }]);
  });

  it('a stick flick moves once and must re-center before the next move', () => {
    const r = new GamepadReader();
    expect(r.update([pad([], 0.9)])).toEqual([{ kind: 'step', dir: 1 }]);
    expect(r.update([pad([], 1)])).toEqual([]);
    expect(r.update([pad([], 0.5)])).toEqual([]);
    expect(r.update([pad([], -0.9)])).toEqual([]); // never came back inside the dead zone
    expect(r.update([pad([], 0.1)])).toEqual([]);
    expect(r.update([pad([], -0.8)])).toEqual([{ kind: 'step', dir: -1 }]);
  });

  it('A confirms, Menu pauses, B goes back; empty slots are ignored', () => {
    const r = new GamepadReader();
    expect(r.update([null, pad([BTN.A])])).toEqual([{ kind: 'confirm' }]);
    expect(r.update([pad([BTN.MENU])])).toEqual([{ kind: 'pause' }]);
    expect(r.update([pad([BTN.B])])).toEqual([{ kind: 'back' }]);
  });

  it('Y and D-pad up jump, once per press', () => {
    const r = new GamepadReader();
    expect(r.update([pad([BTN.Y])])).toEqual([{ kind: 'jump' }]);
    expect(r.update([pad([BTN.Y])])).toEqual([]);
    expect(r.update([pad([BTN.UP])])).toEqual([{ kind: 'jump' }]);
    expect(r.update([pad([BTN.DOWN])])).toEqual([{ kind: 'down' }]);
  });
});
