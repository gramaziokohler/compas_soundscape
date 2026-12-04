
/**
 * Audio Information Utilities
 *
 * Reusable functions for extracting and formatting audio metadata.
 * Used by both impulse response and SED features.
 */

import type { SEDAudioInfo } from "@/types";

/**
 * Load audio file and return both metadata and AudioBuffer for visualization
 *
 * This is similar to loadAudioFileInfo but returns the AudioBuffer as well
 * for waveform visualization purposes.
 *
 * @param file - Audio file to analyze
 * @returns Promise resolving to audio info and buffer, or null on error
 */
export async function loadAudioFileWithBuffer(
  file: File
): Promise<{ audioInfo: SEDAudioInfo; audioBuffer: AudioBuffer } | null> {
  try {
    // Create temporary AudioContext for decoding
    const audioContext = new AudioContext();

    // Read file as ArrayBuffer (raw binary data)
    const arrayBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as ArrayBuffer);
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });

    // Decode audio data to AudioBuffer
    const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);

    // Extract metadata from decoded buffer
    const audioInfo: SEDAudioInfo = {
      duration: audioBuffer.duration,
      sample_rate: audioBuffer.sampleRate,
      num_samples: audioBuffer.length,
      channels: audioBuffer.numberOfChannels === 1
        ? "Mono"
        : audioBuffer.numberOfChannels === 2
        ? "Stereo"
        : `${audioBuffer.numberOfChannels} ch`,
      filename: file.name
    };

    console.log(`[Audio Info] Loaded with buffer: ${file.name}`);
    console.log(`  Duration: ${audioInfo.duration.toFixed(2)}s`);
    console.log(`  Sample Rate: ${audioInfo.sample_rate} Hz`);
    console.log(`  Channels: ${audioInfo.channels}`);

    return { audioInfo, audioBuffer };

  } catch (error) {
    console.error('[Audio Info] Failed to load audio file with buffer:', error);
    return null;
  }
}
