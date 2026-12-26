import Anthropic from '@anthropic-ai/sdk';
import { CRITIQUE_PROMPT, CRITIQUE_SCHEMA, LIVE_NOTE, TRIAGE_PROMPT, TRIAGE_SCHEMA, toVerdict } from './rubric.js';

const TRIAGE_MODEL = 'claude-haiku-5-5';

// OpenRouter accepts the same requests as the Claude API, but has its own model names and extras.
const OPENROUTER_NAMES = {
  'claude-haiku-5-5': 'anthropic/claude-haiku-5.5',
  'claude-sonnet-5-6': 'anthropic/claude-sonnet-5.6',
  'claude-opus-5-6': 'anthropic/claude-opus-5.6',
};

export const isOpenRouterKey = (apiKey) => apiKey.startsWith('sk-or-');

/** The parts of a request that depend on whose key it is. */
export function serviceOptions(apiKey, model, { review = false } = {}) {
  if (isOpenRouterKey(apiKey)) {
    // Only use providers that support every setting and do not train on what is sent.
    return { model: OPENROUTER_NAMES[model], provider: { require_parameters: true, data_collection: 'deny' } };
  }
  // If a safety filter declines a chart, the Claude API can retry on another model. OpenRouter rejects this option.
  return review ? { model, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : { model };
}

// The key is the user's own and stays in extension storage, which web pages cannot read.
const connect = (apiKey) => new Anthropic({
  apiKey,
  baseURL: isOpenRouterKey(apiKey) ? __OPENROUTER_API__ : __CLAUDE_API__,
  dangerouslyAllowBrowser: true,
  timeout: 120_000,
});

const imageBlock = ({ mediaType, data }) => ({ type: 'image', source: { type: 'base64', media_type: mediaType, data } });

/** Cheap yes/no: is this a chart at all? */
export async function isChart(apiKey, image) {
  const response = await connect(apiKey).messages.create({
    ...serviceOptions(apiKey, TRIAGE_MODEL),
    max_tokens: 200,
    thinking: { type: 'disabled' },
    output_config: { effort: 'low', format: { type: 'json_schema', schema: TRIAGE_SCHEMA } },
    system: TRIAGE_PROMPT,
    messages: [{ role: 'user', content: [imageBlock(image), { type: 'text', text: 'Classify this image.' }] }],
  });
  if (response.stop_reason === 'refusal') return false;
  return readJson(response).kind === 'chart';
}

/** Full review of one chart. */
export async function critique(apiKey, model, image, { postText, altText, live }) {
  // Streaming matters here: Chrome stops a worker whose request gets no reply for 30 seconds.
  const response = await connect(apiKey).beta.messages.stream({
    ...serviceOptions(apiKey, model, { review: true }),
    max_tokens: 16000,
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: CRITIQUE_SCHEMA } },
    system: CRITIQUE_PROMPT,
    messages: [{
      role: 'user',
      content: [
        imageBlock(image),
        { type: 'text', text: `${live ? `${LIVE_NOTE}\n` : ''}Review this chart. Material posted with it, as JSON:\n${JSON.stringify({ post_text: postText, alt_text: altText })}` },
      ],
    }],
  }).finalMessage();
  return toVerdict(readJson(response));
}

function readJson(response) {
  if (response.stop_reason !== 'end_turn') throw new Error(`The review stopped early (${response.stop_reason}).`);
  return JSON.parse(response.content.filter((b) => b.type === 'text').map((b) => b.text).join(''));
}

/** Plain-language reason for the badge and popup. */
export function explainError(error) {
  if (error instanceof Anthropic.AuthenticationError) return 'Your API key was not accepted. Check it in settings.';
  if (error instanceof Anthropic.PermissionDeniedError) return 'Your API key was refused. It may have reached its spending limit, or may not allow this model.';
  if (error instanceof Anthropic.RateLimitError) return 'Too many requests right now. Try again in a minute.';
  if (error instanceof Anthropic.APIConnectionError) return 'Could not reach the API.';
  if (error instanceof Anthropic.APIError && error.status === 402) return 'Your API account is out of credit. Add some, then reload the page.';
  if (error instanceof Anthropic.APIError) return `The API returned an error: ${error.message}`;
  return error.message;
}
