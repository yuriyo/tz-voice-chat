/** Converts #rrggbb (or #rgb) hex to [r, g, b] (0–255). */
export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/** Converts r, g, b (0–255) to [h (0–360), s (0–100), l (0–100)]. */
function rgbToHsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h;
  switch (max) {
    case r: h = ((g - b) / d + (g < b ? 6 : 0)) / 6; break;
    case g: h = ((b - r) / d + 2) / 6; break;
    default: h = ((r - g) / d + 4) / 6;
  }
  return [h * 360, s * 100, l * 100];
}

/** Converts h (0–360), s (0–100), l (0–100) to [r, g, b] (0–255). */
function hslToRgb(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

/**
 * Adjusts the HSL lightness of a hex color by `delta` percentage points.
 * Returns an `rgb(r, g, b)` CSS string.
 */
export function adjustLightness(hex, delta) {
  const [r, g, b] = hexToRgb(hex);
  const [h, s, l] = rgbToHsl(r, g, b);
  const [r2, g2, b2] = hslToRgb(h, s, Math.max(0, Math.min(100, l + delta)));
  return `rgb(${r2}, ${g2}, ${b2})`;
}

/**
 * Returns an `rgba(r, g, b, alpha)` CSS string for the given hex + alpha.
 */
export function hexToRgba(hex, alpha) {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Adds an alpha channel to an `rgb(r, g, b)` string returned by adjustLightness().
 */
export function withAlpha(rgbStr, alpha) {
  return rgbStr.replace('rgb(', 'rgba(').replace(')', `, ${alpha})`);
}
