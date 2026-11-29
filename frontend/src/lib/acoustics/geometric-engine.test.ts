import { describe, expect, it } from 'vitest';
import { GA_ENGINE, PYROOMACOUSTICS_SIMULATION_MODE_FOA, PYROOMACOUSTICS_SIMULATION_MODE_HOA, PYROOMACOUSTICS_SIMULATION_MODE_MONO } from '@/utils/constants';
import { effectiveEngineSettings, engineFormFields, gridRunSettings, hasGridPairs } from './geometric-engine';

describe('a ray-traced run with grid listeners', () => {
  it('runs MONO or FOA with the SH-moments tail and no diffraction', () => {
    const { settings, changes } = gridRunSettings({
      simulation_mode: PYROOMACOUSTICS_SIMULATION_MODE_HOA, ambisonic_order: 3, tail: 'reference', diffraction: 'udfa',
    });
    expect(settings).toMatchObject({ simulation_mode: PYROOMACOUSTICS_SIMULATION_MODE_FOA, tail: GA_ENGINE.TAIL_MOMENTS, diffraction: GA_ENGINE.DIFFRACTION_OFF });
    expect(settings.ambisonic_order).toBeUndefined();
    // the tail changes silently (the card shows it); SOA / TOA and diffraction are reported
    expect(changes).toHaveLength(2);
  });

  it('leaves a MONO run without diffraction as it is', () => {
    const { settings, changes } = gridRunSettings({ simulation_mode: PYROOMACOUSTICS_SIMULATION_MODE_MONO });
    expect(settings).toEqual({ simulation_mode: PYROOMACOUSTICS_SIMULATION_MODE_MONO });
    expect(changes).toEqual([]);
  });

  it('is applied only when asked', () => {
    const base = { simulation_mode: PYROOMACOUSTICS_SIMULATION_MODE_FOA, tail: 'reference', diffraction: 'udfa' };
    expect(effectiveEngineSettings(base, null).settings.tail).toBe('reference');
    expect(effectiveEngineSettings(base, null, true).settings).toMatchObject({ tail: GA_ENGINE.TAIL_MOMENTS, diffraction: GA_ENGINE.DIFFRACTION_OFF });
  });

  it('tells grid pairs from the others', () => {
    expect(hasGridPairs([{}, { receiver_kind: 'grid' }])).toBe(true);
    expect(hasGridPairs([{}])).toBe(false);
  });

  it('sends the stored paths order when set', () => {
    expect(engineFormFields({ simulation_mode: PYROOMACOUSTICS_SIMULATION_MODE_MONO, paths_max_order: 3 }).paths_max_order).toBe('3');
    expect(engineFormFields({ simulation_mode: PYROOMACOUSTICS_SIMULATION_MODE_MONO }).paths_max_order).toBeUndefined();
  });
});
