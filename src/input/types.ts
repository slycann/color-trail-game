// What every control scheme sends to the game.

export type ControlMode = 'keyboard' | 'mouse' | 'touch' | 'gamepad';

export type Intent =
  | { kind: 'step'; dir: -1 | 1 } // move one lane left/right
  | { kind: 'lane'; lane: number } // go straight to a lane (mouse)
  | { kind: 'jump' } // hop over the next row (when you have jumps); also "up" when picking initials
  | { kind: 'down' } // "down" when picking initials
  | { kind: 'confirm' } // start / play again (also jumps during a run)
  | { kind: 'pause' }
  | { kind: 'back' }; // leave a menu

export type IntentSink = (intent: Intent) => void;
