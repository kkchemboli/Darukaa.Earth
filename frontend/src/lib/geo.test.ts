import { describe, expect, it } from 'vitest';
import { centroidOf } from './geo';

describe('centroidOf', () => {
  it('averages the exterior ring', () => {
    const c = centroidOf([
      [
        [0, 0],
        [4, 0],
        [4, 4],
        [0, 4],
        [0, 0],
      ],
    ]);
    expect(c.longitude).toBeCloseTo(1.6);
    expect(c.latitude).toBeCloseTo(1.6);
  });

  it('returns origin for empty input', () => {
    expect(centroidOf([])).toEqual({ longitude: 0, latitude: 0 });
  });
});
