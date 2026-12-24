/** Reduce y convierte a data URL: la imagen queda dentro de la base cifrada. */
export async function toDataUrl(file: File, maxSide = 1400): Promise<string> {
  if (file.size > 15 << 20) throw new Error('La imagen supera 15 MB');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  // WebP conserva transparencia y pesa poco.
  return canvas.toDataURL('image/webp', 0.85);
}
