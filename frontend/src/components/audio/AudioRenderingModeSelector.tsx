/**
 * Audio rendering mode type, one of:
 * - No Acoustics: Dry signal only (no room acoustics)
 * - ShoeBox Acoustics: Advanced HRTF with room acoustics
 * - Precise Acoustics: User-uploaded impulse response convolution
 */

'use client';


export type AudioRenderingMode = 'anechoic' | 'resonance' | 'precise';
