import * as THREE from 'three';
import { TEAM } from './constants.js';

// The two paint colours. Enemies' is fixed; yours is picked on the start screen.
//
// YOURS and THEIRS are live: shaders and long-lived materials hold these very
// objects, so setYourPaint recolours everything at once, dried paint included.
// (`new Material({ color: YOURS })` copies it, which is fine for short-lived
// things; for ones that last, assign `material.color = YOURS` afterwards.)

/**
 * The colours on offer. Each has to stand out from the enemies' purple, for
 * colour-blind players too: at least 2.3:1 in contrast, and well apart in hue.
 * That rules out blues, pinks and deep reds. They also sit behind black text.
 * `deep` is a darker shade, for where the colour would be lost on white.
 */
export const PAINTS = [
  { id: 'orange', name: 'Orange', hex: '#ff6a13', deep: '#d94f00' },
  { id: 'yellow', name: 'Yellow', hex: '#ffd60a', deep: '#c79a00' },
  { id: 'lime', name: 'Lime', hex: '#a6f21d', deep: '#62a800' },
  { id: 'green', name: 'Green', hex: '#1fdc5c', deep: '#0a9c3a' },
  { id: 'aqua', name: 'Aqua', hex: '#1fe3f5', deep: '#0093a8' },
];

export const YOURS = new THREE.Color();
export const YOURS_DARK = new THREE.Color(); // quiet shots
export const YOURS_PALE = new THREE.Color(); // the hot core of beams and slashes
export const THEIRS = new THREE.Color('#7b2cd6');
export const TEAM_COLOR = { [TEAM.PLAYER]: YOURS, [TEAM.ENEMY]: THEIRS };

const WHITE = new THREE.Color('#ffffff');
const KEY = 'ps-paint';

/** The paint in use: one of PAINTS. */
export let yourPaint;

export function setYourPaint(id) {
  yourPaint = PAINTS.find((p) => p.id === id) ?? PAINTS[0];
  YOURS.set(yourPaint.hex);
  YOURS_DARK.copy(YOURS).multiplyScalar(0.5);
  YOURS_PALE.copy(YOURS).lerp(WHITE, 0.45);
  const { style } = document.documentElement;
  style.setProperty('--you', yourPaint.hex);
  style.setProperty('--you-deep', yourPaint.deep);
  localStorage.setItem(KEY, yourPaint.id);
}

setYourPaint(localStorage.getItem(KEY));
