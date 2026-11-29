import { describe, expect, it } from 'vitest';
import { GRID_HEATMAP } from '@/utils/constants';
import { gridAverageMetrics, gridHeatmapsOf, gridHeatmapValues, isPendingGridPoint, soundsAtSources, valueRange, withPointPaths } from './grid-heatmap';
import type { GridHeatmapDocument, GridPointParameters } from '@/types/gridHeatmap';
import type { AcousticPathsPayload } from '@/types/acousticPaths';

function point(spl: number, t30: number, d50: number): GridPointParameters {
  const rows = (v: number) => [v, v + 1];
  return {
    bands: { spl: rows(spl), g: rows(spl + 20), t30: rows(t30), t20: rows(t30), edt: rows(t30), c50: rows(0), c80: rows(2), d50: rows(d50 * 100) },
    single: { spl, g: spl + 20, t30, t20: t30, edt: t30, c50: 0, c80: 2, d50 },
  };
}

const DOC: GridHeatmapDocument = {
  grid_id: 'grid-listener-a',
  bands: [500, 1000],
  parameters: ['spl', 'g', 't30', 't20', 'edt', 'c50', 'c80', 'd50'],
  point_index: [0, 1, 2],
  points: [[0, 0, 1], [1, 0, 1], [9, 9, 9]],
  inside: [true, true, false],
  sources: [
    { id: 's1', position: [0, 0, 1], points: [point(-10, 0.8, 0.6), point(-16, 0.9, 0.4), null] },
    { id: 's2', position: [1, 0, 1], points: [point(-16, 0.7, 0.5), point(-10, 0.6, 0.7), null] },
  ],
  all: [point(-9, 0.75, 0.55), point(-9, 0.7, 0.6), null],
};

describe('grid heatmap values', () => {
  it('adds the sources in energy with their live levels', () => {
    const v = gridHeatmapValues(DOC, 'spl', GRID_HEATMAP.BROADBAND, GRID_HEATMAP.ALL_SOURCES, { s1: 80, s2: 80 });
    expect(v[0]).toBeCloseTo(10 * Math.log10(10 ** 7 + 10 ** 6.4), 6);
    expect(v[2]).toBeNull();
  });

  it('leaves a silent source out of the level', () => {
    const v = gridHeatmapValues(DOC, 'spl', GRID_HEATMAP.BROADBAND, GRID_HEATMAP.ALL_SOURCES, { s1: 80, s2: null });
    expect(v[0]).toBeCloseTo(70, 6);
  });

  it('reads one source, a band, and the run combination for the other parameters', () => {
    expect(gridHeatmapValues(DOC, 't30', 1, 's2', null)).toEqual([1.7, 1.6, null]);
    expect(gridHeatmapValues(DOC, 't30', GRID_HEATMAP.BROADBAND, GRID_HEATMAP.ALL_SOURCES, { s1: 80 })).toEqual([0.75, 0.7, null]);
    // the single D50 shows in % like its bands
    expect(gridHeatmapValues(DOC, 'd50', GRID_HEATMAP.BROADBAND, 's1', null)[0]).toBeCloseTo(60, 6);
  });

  it('gives the range of the finite values', () => {
    expect(valueRange([null, 2, -1, null])).toEqual({ min: -1, max: 2 });
    expect(valueRange([null])).toBeNull();
  });

  it('averages the run over the points inside the room', () => {
    const m = gridAverageMetrics([DOC]);
    expect(m?.params.t30).toBeCloseTo(0.725, 9);
    expect(m?.params.d50).toBeCloseTo(0.575, 9);
    expect(m?.bands.values.T30).toEqual([0.725, 1.725]);
    expect(m?.bands.pairs).toBe(2);
    expect(gridAverageMetrics([])).toBeNull();
  });

  it('keeps the heard IRs only for an on-demand grid point without IRs yet', () => {
    const grids = { card: ['grid-listener-a'] };
    expect(isPendingGridPoint('grid-listener-a-3', grids, {})).toBe(true);
    expect(isPendingGridPoint('grid-listener-a-3', grids, { s1: { 'grid-listener-a-3': { id: 'ir' } as never } })).toBe(false);
    expect(isPendingGridPoint('grid-listener-b-3', grids, {})).toBe(false);
    expect(isPendingGridPoint('listener-1', grids, {})).toBe(false);
  });

  it('gives each simulated source the scene sounds at its position, whatever scene ran it', () => {
    const sources = { 'pos_1_0_1': [1, 0, 1], 'pos_5_0_1~dabc': [5, 0, 1] };
    const sounds = [
      { id: 'other-scene', position: [1.2, 0, 1] },   // near the omni source
      { id: 'voice', position: [5, 0.1, 1] },         // only a directional row there: inherited
      { id: 'far', position: [20, 0, 1] },             // no source nearby
    ];
    expect(soundsAtSources(sources, sounds)).toEqual({ 'pos_1_0_1': ['other-scene'], 'pos_5_0_1~dabc': ['voice'] });
  });

  it('reads the grids of a job result', () => {
    expect(gridHeatmapsOf({ grid_heatmaps: [{ grid_id: 'g' }] })).toHaveLength(1);
    expect(gridHeatmapsOf({ ir_files: [] })).toEqual([]);
    expect(gridHeatmapsOf(null)).toEqual([]);
  });
});

describe('a point\'s sound paths', () => {
  const run: AcousticPathsPayload = {
    speed_of_sound: 343, notes: [],
    sources: [{ id: 's1', position: [0, 0, 1] }],
    receivers: [{ id: 'listener', position: [2, 0, 1] }],
    reflections: { max_order: 1, paths: [{ s: 0, r: 0, order: 0, points: [], distance: 2, delay_ms: 5, level_db: 0 }] },
  };
  const own: AcousticPathsPayload = {
    speed_of_sound: 343, notes: [],
    sources: [{ id: 's2', position: [1, 0, 1] }, { id: 's1', position: [0, 0, 1] }],
    receivers: [{ id: 'grid-listener-a-0', position: [0, 0, 1] }],
    reflections: { max_order: 2, paths: [{ s: 1, r: 0, order: 2, points: [], distance: 9, delay_ms: 26, level_db: -9 }] },
  };

  it('joins the run\'s, matching sources by id and appending the point', () => {
    const merged = withPointPaths(run, own);
    expect(merged?.sources.map((s) => s.id)).toEqual(['s1', 's2']);
    expect(merged?.receivers.map((r) => r.id)).toEqual(['listener', 'grid-listener-a-0']);
    expect(merged?.reflections?.max_order).toBe(2);
    expect(merged?.reflections?.paths[1]).toMatchObject({ s: 0, r: 1, order: 2 });
  });

  it('keeps either side alone', () => {
    expect(withPointPaths(run, null)).toBe(run);
    expect(withPointPaths(null, own)).toBe(own);
  });
});
