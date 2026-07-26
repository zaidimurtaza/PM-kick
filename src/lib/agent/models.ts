import { anthropic } from "@ai-sdk/anthropic";
import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import { createProviderRegistry } from "ai";
import { badRequest } from "@/lib/validate";
import type { AgentModelInfo } from "./types";

/**
 * Multi-provider model registry. A model is only offered when its provider's
 * API key is present, and the client-supplied id is validated against this
 * allowlist — the model id in the request body is user input.
 */

const registry = createProviderRegistry({ anthropic, google, groq });

const ENV_KEYS: Record<AgentModelInfo["provider"], string> = {
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_GENERATIVE_AI_API_KEY",
  groq: "GROQ_API_KEY",
};

/** Ordered by preference — the first available model is the default. */
const CATALOG: AgentModelInfo[] = [
  { id: "anthropic:claude-sonnet-5", label: "Claude Sonnet 5", provider: "anthropic", supportsVision: true, supportsDocuments: true },
  { id: "anthropic:claude-haiku-4-5", label: "Claude Haiku 4.5", provider: "anthropic", supportsVision: true, supportsDocuments: true },
  // Flash tier only: Gemini's free tier has no usable Pro quota, and a model
  // that always 429s is worse than one that isn't offered. Add a Pro entry
  // (e.g. "google:gemini-3.1-pro-preview") once the key has billing attached.
  { id: "google:gemini-3.6-flash", label: "Gemini 3.6 Flash", provider: "google", supportsVision: true, supportsDocuments: true },
  { id: "google:gemini-3.5-flash", label: "Gemini 3.5 Flash", provider: "google", supportsVision: true, supportsDocuments: true },
  { id: "groq:openai/gpt-oss-120b", label: "GPT-OSS 120B (Groq)", provider: "groq", supportsVision: false, supportsDocuments: false },
  { id: "groq:llama-3.3-70b-versatile", label: "Llama 3.3 70B (Groq)", provider: "groq", supportsVision: false, supportsDocuments: false },
  { id: "groq:qwen/qwen3.6-27b", label: "Qwen 3.6 27B (Groq)", provider: "groq", supportsVision: false, supportsDocuments: false },
  { id: "groq:llama-3.1-8b-instant", label: "Llama 3.1 8B — fastest (Groq)", provider: "groq", supportsVision: false, supportsDocuments: false },
];

/** Models usable with the API keys configured in this deployment. */
export function availableModels(): AgentModelInfo[] {
  return CATALOG.filter(m => !!process.env[ENV_KEYS[m.provider]]);
}

/**
 * Validates a client-supplied model id against the allowlist and returns the
 * language model. Falls back to the first available model when the id is
 * absent.
 * @throws {ApiError} 400 when no provider key is configured or id is unknown
 */
export function resolveModel(modelId: unknown) {
  const models = availableModels();
  if (models.length === 0) {
    throw badRequest("No AI provider is configured. Set ANTHROPIC_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY, or GROQ_API_KEY.");
  }
  const id = typeof modelId === "string" && modelId ? modelId : models[0].id;
  const match = models.find(m => m.id === id);
  if (!match) throw badRequest(`Unknown or unavailable model: ${id}`);
  return { model: registry.languageModel(match.id as Parameters<typeof registry.languageModel>[0]), info: match };
}
