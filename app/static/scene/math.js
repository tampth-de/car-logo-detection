export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

export const lerp = (from, to, t) => from + (to - from) * t;

export const ease = (from, to, speed, dt) => lerp(from, to, 1 - Math.exp(-speed * dt));

export const radians = (degrees) => (degrees * Math.PI) / 180;
