import { describe, expect, it } from 'vitest';
import { groupDryStems, resolveClipEntityPosition, stemPositionKey } from './stem-groups';

const at = (x: number, y: number, z: number): [number, number, number] => [x, y, z];

describe('resolveClipEntityPosition', () => {
  it('uses the track default when the clip has no link', () => {
    expect(resolveClipEntityPosition(undefined, [])).toBeNull();
  });

  it('prefers the entity\'s current centre over the position stored on the link', () => {
    const position = resolveClipEntityPosition(
      { entityIndex: 1, entityPosition: [9, 9, 9] },
      [
        { position: [0, 0, 0] },
        { bounds: { center: [1, 2, 3] }, position: [4, 5, 6] },
      ],
    );
    expect(position).toEqual([1, 2, 3]);
  });

  it('uses the entity position when it has no centre, and the stored link when the entity is gone', () => {
    expect(resolveClipEntityPosition(
      { entityIndex: 0, entityPosition: [9, 9, 9] },
      [{ position: [1, 0, 0] }],
    )).toEqual([1, 0, 0]);
    expect(resolveClipEntityPosition(
      { entityIndex: 3, entityPosition: [2, 0, 1] },
      [{ position: [1, 0, 0] }],
    )).toEqual([2, 0, 1]);
  });
});

describe('groupDryStems', () => {
  it('keeps one track as one stem, including clips that sit on the track position', () => {
    const clips = [null, at(0, 0, 0), at(0, 0, 0.0004)];
    const stems = groupDryStems(clips.length, (i) => clips[i], at(0, 0, 0), false);
    expect(stems).toHaveLength(1);
    expect(stems[0].isDefault).toBe(true);
    expect(stems[0].clipIndices).toEqual([0, 1, 2]);
    expect(stems[0].position).toEqual([0, 0, 0]);
  });

  it('splits a track whose clips play from two object positions, default first', () => {
    const clips = [null, at(2, 0, 1), at(2, 0, 1), null];
    const stems = groupDryStems(clips.length, (i) => clips[i], at(0, -1, 1.5), false);
    expect(stems.map((stem) => stem.clipIndices)).toEqual([[0, 3], [1, 2]]);
    expect(stems[0].position).toEqual([0, -1, 1.5]);
    expect(stems[1].position).toEqual([2, 0, 1]);
    expect(stems[1].isDefault).toBe(false);
  });

  it('does not emit an empty default stem when every clip is linked elsewhere', () => {
    const clips = [at(3, 0, 0), at(4, 0, 0), at(3, 0, 0)];
    const stems = groupDryStems(clips.length, (i) => clips[i], at(0, 0, 0), false);
    expect(stems.map((stem) => [stem.clipIndices, stem.position])).toEqual([
      [[0, 2], [3, 0, 0]],
      [[1], [4, 0, 0]],
    ]);
  });

  it('keeps positions 5 mm apart apart, and positions under 1 mm together', () => {
    expect(stemPositionKey([1, 0, 0])).toBe(stemPositionKey([1.0004, 0, 0]));
    expect(stemPositionKey([1, 0, 0])).not.toBe(stemPositionKey([1.005, 0, 0]));
    const apart = groupDryStems(2, (i) => (i === 0 ? at(1, 0, 0) : at(1.005, 0, 0)), null, false);
    expect(apart).toHaveLength(2);
  });

  it('does not split a global bed by the objects its clips are linked to', () => {
    const clips = [at(0, 0, 0), at(8, 0, 0)];
    const stems = groupDryStems(clips.length, (i) => clips[i], at(0, 0, 0), true);
    expect(stems).toEqual([{
      clipIndices: [0, 1],
      position: null,
      isDefault: true,
    }]);
  });

  it('returns nothing for a track with no clips', () => {
    expect(groupDryStems(0, () => null, at(0, 0, 0), false)).toEqual([]);
  });
});
