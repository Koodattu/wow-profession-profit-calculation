/** WoW quality colour, from poor (grey) to legendary (orange). */
export function getItemQualityClass(quality: number | null | undefined): string {
  return quality != null && quality >= 0 && quality <= 8 ? `quality-${quality}` : "quality-1";
}
