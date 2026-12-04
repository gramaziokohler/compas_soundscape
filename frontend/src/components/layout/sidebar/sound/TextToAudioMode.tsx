'use client';

/** Sound card configuration UI for text-to-audio generation with the prompt, duration, guidance and seed settings. */

import { useState } from 'react';
import type { SoundGenerationConfig } from '@/types';
import { RangeSlider } from '@/components/ui/RangeSlider';
import { ToggleField } from '@/components/ui/ToggleField';
import { ModifiedMark, ModifiedCornerMark, useIsFieldModified } from '@/components/ui/ModifiedMark';
import { ChevronDown, ChevronRight, SlidersHorizontal } from 'lucide-react';
import { pauseStore, commitStore, globalUndo, globalRedo, useUIStore } from '@/store';
import { useBatchedSlider } from '@/hooks/useBatchedSlider';
import { useSoundscapeStore } from '@/store';
import {
  AUDIO_MODEL_ELEVENLABS,
  AUDIO_MODEL_SA3,
  DEFAULT_DURATION_SECONDS,
  DEFAULT_GUIDANCE_SCALE,
  DEFAULT_PROMPT_INFLUENCE,
  DEFAULT_SEED_COPIES,
  MAX_SEED_COPIES,
  PROMPT_INFLUENCE_MAX,
  PROMPT_INFLUENCE_MIN,
  PROMPT_INFLUENCE_STEP,
  STABLE_AUDIO_DEFAULT_GUIDANCE,
  STABLE_AUDIO_GUIDANCE_MAX,
  STABLE_AUDIO_GUIDANCE_MIN,
  STABLE_AUDIO_GUIDANCE_STEP,
  normalizeSoundCategory,
} from '@/utils/constants';

/**
 * TextToAudioMode Component
 *
 * Configuration UI for text-to-audio sound generation mode.
 * Allows users to enter a prompt and configure generation parameters.
 */

export interface TextToAudioModeProps {
  config: SoundGenerationConfig;
  index: number;
  onUpdateConfig: (index: number, field: keyof SoundGenerationConfig, value: any) => void;
  /** When true, only renders the textarea (sliders are omitted — rendered separately as collapsible). */
  hideSliders?: boolean;
}

/**
 * Standalone sliders panel — used in the collapsible section.
 *
 * TangoFlux: Duration / Guidance / Variants.
 * ElevenLabs: Prompt influence / Loopable / Variants (duration is auto-detected
 * by the model, so the Duration slider is omitted for ElevenLabs).
 */
function TextToAudioSliders({
  config,
  index,
  onUpdateConfig,
}: Omit<TextToAudioModeProps, 'hideSliders'>) {
  const audioModel = useSoundscapeStore((s) => s.audioModel);
  const isElevenLabs = audioModel === AUDIO_MODEL_ELEVENLABS;
  const isSA3 = audioModel === AUDIO_MODEL_SA3;
  const isBackground = normalizeSoundCategory(config.category) === 'background';
  const isModified = useIsFieldModified();

  const durationSlider = useBatchedSlider<number>('soundscape', (v) =>
    onUpdateConfig(index, 'duration', v),
  );
  const guidanceSlider = useBatchedSlider<number>('soundscape', (v) =>
    onUpdateConfig(index, 'guidance_scale', v),
  );
  const promptInfluenceSlider = useBatchedSlider<number>('soundscape', (v) =>
    onUpdateConfig(index, 'prompt_influence', v),
  );
  const variantsSlider = useBatchedSlider<number>('soundscape', (v) =>
    onUpdateConfig(index, 'seed_copies', v),
  );

  return (
    <>
      <div className="card-stack--tight">
        {isElevenLabs ? (
          <RangeSlider
            label="Prompt influence"
            modified={isModified('prompt_influence')}
            value={config.prompt_influence ?? DEFAULT_PROMPT_INFLUENCE}
            min={PROMPT_INFLUENCE_MIN}
            max={PROMPT_INFLUENCE_MAX}
            step={PROMPT_INFLUENCE_STEP}
            defaultValue={DEFAULT_PROMPT_INFLUENCE}
            onDragStart={promptInfluenceSlider.onDragStart}
            onChange={promptInfluenceSlider.onChange}
            onChangeCommitted={promptInfluenceSlider.onCommit}
            showLabels={false}
            hoverText="Higher = follows your prompt more literally; lower = more creative variation. Duration is auto-detected by ElevenLabs."
          />
        ) : (
          <RangeSlider
            label="Duration"
            modified={isModified('duration')}
            value={config.duration}
            min={1}
            max={30}
            step={1}
            unit="s"
            defaultValue={DEFAULT_DURATION_SECONDS}
            onDragStart={durationSlider.onDragStart}
            onChange={durationSlider.onChange}
            onChangeCommitted={durationSlider.onCommit}
            showLabels={false}
          />
        )}

        {isSA3 ? (
          <RangeSlider
            label="Guidance"
            modified={isModified('guidance_scale')}
            value={config.guidance_scale ?? STABLE_AUDIO_DEFAULT_GUIDANCE}
            min={STABLE_AUDIO_GUIDANCE_MIN}
            max={STABLE_AUDIO_GUIDANCE_MAX}
            step={STABLE_AUDIO_GUIDANCE_STEP}
            defaultValue={STABLE_AUDIO_DEFAULT_GUIDANCE}
            onDragStart={guidanceSlider.onDragStart}
            onChange={guidanceSlider.onChange}
            onChangeCommitted={guidanceSlider.onCommit}
            showLabels={false}
            hoverText="Stable Audio 3 guidance (0-1). Recommended: 0.9."
          />
        ) : !isElevenLabs && (
          <RangeSlider
            label="Guidance"
            modified={isModified('guidance_scale')}
            value={config.guidance_scale ?? DEFAULT_GUIDANCE_SCALE}
            min={0}
            max={10}
            step={0.5}
            defaultValue={DEFAULT_GUIDANCE_SCALE}
            onDragStart={guidanceSlider.onDragStart}
            onChange={guidanceSlider.onChange}
            onChangeCommitted={guidanceSlider.onCommit}
            showLabels={false}
            hoverText="Low guidance = AI model can get creative, but follows less your prompts"
          />
        )}

        {isElevenLabs && (
          <ToggleField
            checked={config.loop ?? isBackground}
            onChange={(v) => onUpdateConfig(index, 'loop', v)}
            label="Loopable"
            modified={isModified('loop')}
            badge={isBackground ? 'Background' : undefined}
          />
        )}

        <RangeSlider
          label="Variants"
          modified={isModified('seed_copies')}
          value={config.seed_copies}
          min={1}
          max={MAX_SEED_COPIES}
          step={1}
          defaultValue={DEFAULT_SEED_COPIES}
          onDragStart={variantsSlider.onDragStart}
          onChange={variantsSlider.onChange}
          onChangeCommitted={variantsSlider.onCommit}
          showLabels={false}
          hoverText="This will generate multiple variants of sounds from your prompt"
        />
      </div>
    </>
  );
}

/** Config fields edited by TextToAudioSliders. */
const SLIDER_FIELDS = ['duration', 'guidance_scale', 'prompt_influence', 'loop', 'seed_copies'];

/** Collapsible "Additional settings" panel wrapping the generation sliders. */
function AdditionalSettings({
  config,
  index,
  onUpdateConfig,
}: Omit<TextToAudioModeProps, 'hideSliders'>) {
  const [isExpanded, setIsExpanded] = useState(false);
  const openAdvancedSettingsAt = useUIStore((s) => s.openAdvancedSettingsAt);
  const isModified = useIsFieldModified();
  // Flag the collapsed group when one of its sliders was edited since generation.
  const hasModifiedSlider = SLIDER_FIELDS.some(isModified);

  return (
    <div className="mt-0">
      <button
        onClick={() => setIsExpanded((v) => !v)}
        className="flex items-center gap-1.5 w-full text-left text-xs text-secondary-hover hover:text-foreground transition-colors"
      >
        {isExpanded ? <ChevronDown size={11} className="shrink-0" /> : <ChevronRight size={11} className="shrink-0" />}
        <span>Additional settings{hasModifiedSlider && <ModifiedMark />}</span>
      </button>
      {isExpanded && (
        <div className="card-collapse-body">
          <TextToAudioSliders config={config} index={index} onUpdateConfig={onUpdateConfig} />
          <button
            type="button"
            onClick={() => openAdvancedSettingsAt('text-to-audio')}
            className="flex items-center gap-1.5 w-full text-left text-xs text-secondary-hover hover:text-foreground transition-colors"
          >
            <SlidersHorizontal size={11} className="shrink-0" />
            <span>Even more settings</span>
          </button>
        </div>
      )}
    </div>
  );
}

export function TextToAudioMode({ config, index, onUpdateConfig, hideSliders }: TextToAudioModeProps) {
  const isModified = useIsFieldModified();

  return (
    <>
      <div className="relative">
      <ModifiedCornerMark show={isModified('prompt')} />
      <textarea
        value={config.prompt}
        onChange={(e) => onUpdateConfig(index, 'prompt', e.target.value)}
        onFocus={() => pauseStore('soundscape')}
        onBlur={() => setTimeout(() => commitStore('soundscape'), 0)}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key === 'z') {
            e.preventDefault();
            commitStore('soundscape');
            globalUndo();
            pauseStore('soundscape');
          }
          if ((e.ctrlKey || e.metaKey) && (e.shiftKey ? e.key === 'z' : e.key === 'y')) {
            e.preventDefault();
            commitStore('soundscape');
            globalRedo();
            pauseStore('soundscape');
          }
        }}
        placeholder="e.g., Hammer hitting wooden table"
        className="w-full h-16 p-2 text-xs rounded-lg bg-secondary-lighter text-foreground border border-secondary-light focus:border-primary focus:ring-1 focus:ring-primary outline-none"
        rows={2}
      />
      </div>

      {hideSliders ? (
        <AdditionalSettings config={config} index={index} onUpdateConfig={onUpdateConfig} />
      ) : (
        <TextToAudioSliders config={config} index={index} onUpdateConfig={onUpdateConfig} />
      )}
    </>
  );
}

