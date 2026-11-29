import { describe, expect, it } from 'vitest';
import { arrowDirection, listenerInDirection, type PlacedListener } from './listenerNavigation';

// a 3 × 3 grid, 2 m apart, at z = 1.5
const grid: PlacedListener[] = [];
for (let row = 0; row < 3; row++) {
  for (let col = 0; col < 3; col++) grid.push({ id: `g-${row * 3 + col}`, position: [col * 2, row * 2, 1.5] });
}

describe('Shift+arrow navigation', () => {
  it('steps to the neighbour the arrow points to, looking along -Y (yaw 0)', () => {
    // yaw 0 looks along -Y: up = -Y, right = -X
    expect(listenerInDirection(grid, 'g-4', arrowDirection('ArrowUp', 0))).toBe('g-1');
    expect(listenerInDirection(grid, 'g-4', arrowDirection('ArrowDown', 0))).toBe('g-7');
    expect(listenerInDirection(grid, 'g-4', arrowDirection('ArrowRight', 0))).toBe('g-3');
    expect(listenerInDirection(grid, 'g-4', arrowDirection('ArrowLeft', 0))).toBe('g-5');
  });

  it('follows the view as it turns', () => {
    // a quarter turn: up now points along +X
    const up = arrowDirection('ArrowUp', -Math.PI / 2);
    expect(up[0]).toBeCloseTo(1, 9);
    expect(listenerInDirection(grid, 'g-4', up)).toBe('g-5');
  });

  it('stops at the edge and prefers the point straight ahead', () => {
    expect(listenerInDirection(grid, 'g-1', arrowDirection('ArrowUp', 0))).toBeNull();
    const listeners: PlacedListener[] = [
      { id: 'here', position: [0, 0, 0] },
      { id: 'ahead', position: [0, -3, 0] },
      { id: 'aside', position: [1.5, -2, 0] },
    ];
    expect(listenerInDirection(listeners, 'here', arrowDirection('ArrowUp', 0))).toBe('ahead');
    expect(listenerInDirection(listeners, 'missing', arrowDirection('ArrowUp', 0))).toBeNull();
  });
});
