/** Texto blanco o negro, el que más contraste dé sobre `#rrggbb` (luminancia WCAG). */
export function onColor(hex: string): '#000000' | '#ffffff' {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // blanco mientras alcance 3:1 (botones en negrita); si no, negro
  return 1.05 / (luminance + 0.05) >= 3 ? '#ffffff' : '#000000';
}
