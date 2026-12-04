"""TangoFlux text encoding and the non-CFG inference path, without loading the model.

Regression: with guidance_scale <= 1 (e.g. the 0.9 that orchestrated and scenario cards send),
inference_flow called encode_text(prompt, num_samples_per_prompt=...), which encode_text did not
accept, so every such GPU `sound` job failed with a TypeError.
"""

from types import SimpleNamespace

import pytest
import torch
from torch import nn

from tangoflux.model import DurationEmbedder, TangoFlux
from diffusers import FlowMatchEulerDiscreteScheduler

EMBED_DIM = 8
JOINT_DIM = 4
AUDIO_SEQ_LEN = 6
PROMPT_TOKENS = 5


class _FakeTokenizer:
    """Returns PROMPT_TOKENS tokens per prompt (last one padding), or max_length when padding to it."""

    model_max_length = 16

    def __call__(self, prompt, max_length, padding, truncation, return_tensors):
        prompts = prompt if isinstance(prompt, list) else [prompt]
        length = max_length if padding == "max_length" else PROMPT_TOKENS
        input_ids = torch.ones(len(prompts), length, dtype=torch.long)
        attention_mask = torch.ones(len(prompts), length, dtype=torch.long)
        attention_mask[:, -1] = 0
        return SimpleNamespace(input_ids=input_ids, attention_mask=attention_mask)


class _FakeTextEncoder:
    device = torch.device("cpu")

    def __call__(self, input_ids, attention_mask):
        batch, length = input_ids.shape
        return (torch.randn(batch, length, EMBED_DIM),)


class _FakeTransformer:
    device = torch.device("cpu")

    def __init__(self):
        self.calls = []

    def __call__(self, hidden_states, encoder_hidden_states, pooled_projections, txt_ids, img_ids, **_):
        self.calls.append(
            {
                "hidden_states": hidden_states.shape,
                "encoder_hidden_states": encoder_hidden_states.shape,
                "pooled_projections": pooled_projections.shape,
                "txt_ids": txt_ids.shape,
                "img_ids": img_ids.shape,
            }
        )
        return (torch.zeros_like(hidden_states),)


def _make_model() -> TangoFlux:
    """A TangoFlux with fake encoder/transformer: no weights, no download."""
    model = TangoFlux.__new__(TangoFlux)
    nn.Module.__init__(model)
    model.tokenizer = _FakeTokenizer()
    model.text_encoder = _FakeTextEncoder()
    model.transformer = _FakeTransformer()
    model.max_text_seq_len = 64
    model.audio_seq_len = AUDIO_SEQ_LEN
    model.noise_scheduler = FlowMatchEulerDiscreteScheduler(num_train_timesteps=1000)
    model.fc = nn.Sequential(nn.Linear(EMBED_DIM, JOINT_DIM), nn.ReLU())
    model.duration_emebdder = DurationEmbedder(EMBED_DIM, min_value=0, max_value=30)
    return model


@pytest.mark.parametrize("num_samples", [1, 3])
def test_encode_text_repeats_per_sample(num_samples):
    model = _make_model()

    embeds, mask = model.encode_text(["rain on a tin roof"], num_samples_per_prompt=num_samples)

    assert embeds.shape == (num_samples, PROMPT_TOKENS, EMBED_DIM)
    assert mask.shape == (num_samples, PROMPT_TOKENS)
    assert mask.dtype == torch.bool
    assert torch.equal(embeds[0], embeds[-1])


def test_encode_text_default_is_one_sample():
    model = _make_model()

    embeds, mask = model.encode_text(["birdsong"])

    assert embeds.shape == (1, PROMPT_TOKENS, EMBED_DIM)
    assert mask.shape == (1, PROMPT_TOKENS)


@pytest.mark.parametrize("num_samples", [1, 2])
def test_encode_text_matches_conditional_half_of_classifier_free(num_samples):
    model = _make_model()

    embeds, mask = model.encode_text(["wind"], num_samples_per_prompt=num_samples)
    cfg_embeds, cfg_mask = model.encode_text_classifier_free(["wind"], num_samples_per_prompt=num_samples)

    # CFG returns [unconditional; conditional]: the conditional half has the same layout.
    assert cfg_embeds[num_samples:].shape == embeds.shape
    assert cfg_mask[num_samples:].shape == mask.shape


@pytest.mark.parametrize("guidance_scale", [0.9, 1.0])
@pytest.mark.parametrize("num_samples", [1, 2])
def test_inference_flow_without_guidance_runs(guidance_scale, num_samples):
    model = _make_model()

    latents = model.inference_flow(
        "footsteps in a corridor",
        num_inference_steps=2,
        guidance_scale=guidance_scale,
        duration=5,
        disable_progress=True,
        num_samples_per_prompt=num_samples,
    )

    assert latents.shape == (num_samples, AUDIO_SEQ_LEN, 64)
    call = model.transformer.calls[0]
    assert call["hidden_states"][0] == num_samples
    assert call["encoder_hidden_states"] == (num_samples, PROMPT_TOKENS + 1, EMBED_DIM)
    assert call["pooled_projections"] == (num_samples, JOINT_DIM)


def test_inference_flow_with_guidance_still_runs():
    model = _make_model()

    latents = model.inference_flow(
        "dog barking", num_inference_steps=2, guidance_scale=4.5, duration=5, disable_progress=True
    )

    assert latents.shape == (1, AUDIO_SEQ_LEN, 64)
    assert model.transformer.calls[0]["hidden_states"][0] == 2
