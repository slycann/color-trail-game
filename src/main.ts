import './ui/styles.css';
import { CONFIG } from './config';
import { Game } from './game/session';

// Offline play on the website (not in the dev server).
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol === 'https:') {
  void navigator.serviceWorker.register('./sw.js');
}

// Stop iOS Safari's double-tap zoom and pinch gestures from fighting the game.
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());

const game = new Game(document.getElementById('scene') as HTMLCanvasElement);
if (import.meta.env.DEV) Object.assign(window, { game, CONFIG }); // poke at it from the console while tuning
