import { clamp } from './math.js';

const TILE_RATIO = 1.52;

export const CENTERED = { x: 0.5, y: 0.5, zoom: 1 };

export function fitTo({ left, top, width, height }, view) {
  const tile = view === 'tile';
  return {
    x: (left + width / 2) / innerWidth,
    y: (top + height * (tile ? 0.5 : 0.53)) / innerHeight,
    zoom: tile
      ? Math.min(width, height * TILE_RATIO) / (innerHeight * 0.552)
      : clamp(Math.min(width / (innerHeight * 0.92), height / (innerHeight * 0.36)), 0.4, 1.12),
  };
}
