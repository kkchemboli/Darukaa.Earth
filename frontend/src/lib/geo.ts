/** Average of an exterior ring — good enough for popup anchoring. */
export function centroidOf(ring: number[][][]): {
  longitude: number;
  latitude: number;
} {
  const points = ring[0] ?? [];
  if (points.length === 0) return { longitude: 0, latitude: 0 };
  let lng = 0;
  let lat = 0;
  for (const [x, y] of points) {
    lng += x;
    lat += y;
  }
  return { longitude: lng / points.length, latitude: lat / points.length };
}
