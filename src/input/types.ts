// What every control scheme sends to the game.

export type ControlMode = 'keyboard' | 'mouse' | 'touch' | 'gamepad';

export type Intent =
  | { kind: 'step'; dir: -1 | 1 } // move one lane left/right
  | { kind: 'lane'; lane: number } // go straight to a lane (mouse)
  | { kind: 'confirm' } // start / play again
  | { kind: 'pause' }
  | { kind: 'back' }; // leave a menu

export type IntentSink = (intent: Intent) => void;
