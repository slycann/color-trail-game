import './ui/styles.css';
import { CONFIG } from './config';
import { Game } from './game/session';
import { telemetry, watchErrors } from './telemetry';

// Offline play on the website (not in the dev server).
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol === 'https:') {
  void navigator.serviceWorker.register('./sw.js');
}

// Stop iOS Safari's double-tap zoom and pinch gestures from fighting the game.
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

watchErrors();

try {
  const game = new Game(document.getElementById('scene') as HTMLCanvasElement);
  telemetry.session(performance.now());
  if (import.meta.env.DEV) Object.assign(window, { game, CONFIG }); // poke at it from the console while tuning
} catch (err) {
  // Usually a browser or device that can't start 3D graphics (WebGL).
  telemetry.session(null);
  telemetry.error(`Game failed to start: ${(err as Error)?.message ?? err}`, 'startup');
  const note = document.createElement('div');
  note.className = 'boot-error';
  note.textContent = "Color Trail couldn't start its 3D graphics on this browser. Try another browser, or turn on hardware acceleration.";
  document.body.append(note);
  console.error(err);
}
