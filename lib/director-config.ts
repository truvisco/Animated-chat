import type { DirectorStatus } from "@/lib/types";

export const LOCAL_MODEL_ID = "muse-local-v1";

export const DEFAULT_OVH_BASE_URL = "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1";
export const DEFAULT_OVH_MODEL = "Qwen3.8-27B";
export const DEFAULT_OMNI_BASE_URL = "https://omni-hub-api.vercel.app/v1";
export const DEFAULT_OMNI_MODEL = "auto";
export const DEFAULT_KILO_BASE_URL = "https://api.kilo.ai/api/gateway/v1";
export const DEFAULT_KILO_MODEL = "kilo-auto/free";
export const DEFAULT_BASETEN_BASE_URL = "https://inference.baseten.co/v1";
export const DEFAULT_BASETEN_MODEL = "zai-org/GLM-5.3";

export type DirectorProvider = {
  /** Short id stored in animations.source, e.g. "ovh". */
  id: string;
  /** Display name for the status pill, e.g. "OVH AI". */
  name: string;
  baseUrl: string;
  model: string;
  /** Null for keyless providers: no Authorization header is sent. */
  apiKey: string | null;
  /** Output token cap for the completion request. */
  maxTokens: number;
  /** Request timeout in milliseconds. */
  timeoutMs: number;
};

function envValue(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function slugify(value: string, fallback: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);
  return slug || fallback;
}

function stripTrailingSlashes(url: string): string {
  return url.replace(/\/+$/, "");
}

function positiveInt(value: string, fallback: number): number {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function buildProvider(
  prefix: "DIRECTOR" | "DIRECTOR_SECONDARY" | "DIRECTOR_FALLBACK",
  defaults: {
    id: string;
    name: string;
    baseUrl: string;
    model: string;
    maxTokens: number;
    timeoutMs: number;
  },
): DirectorProvider {
  const keyEnv = `${prefix}_API_KEY`;
  const name = envValue(`${prefix}_NAME`) || defaults.name;
  return {
    id: slugify(envValue(`${prefix}_ID`) || name, defaults.id),
    name,
    baseUrl: stripTrailingSlashes(envValue(`${prefix}_BASE_URL`) || defaults.baseUrl),
    model: envValue(`${prefix}_MODEL`) || defaults.model,
    apiKey: envValue(keyEnv) || null,
    maxTokens: positiveInt(envValue(`${prefix}_MAX_TOKENS`), defaults.maxTokens),
    timeoutMs: positiveInt(envValue(`${prefix}_TIMEOUT_MS`), defaults.timeoutMs),
  };
}

/**
 * Ordered list of live providers. Every provider is optional-capable:
 * when no API key is set, requests go out keyless. Order: primary,
 * secondary, fallback. The local director is the final fallback.
 */
export function getDirectorProviders(): DirectorProvider[] {
  // Legacy Baseten setup: explicit BASETEN_API_KEY and no generic override.
  if (envValue("BASETEN_API_KEY") && !envValue("DIRECTOR_BASE_URL") && !envValue("DIRECTOR_MODEL")) {
    const name = envValue("DIRECTOR_NAME") || "Baseten";
    return [
      {
        id: slugify(name, "baseten"),
        name,
        baseUrl: stripTrailingSlashes(envValue("BASETEN_BASE_URL") || DEFAULT_BASETEN_BASE_URL),
        model: envValue("BASETEN_MODEL") || DEFAULT_BASETEN_MODEL,
        apiKey: envValue("BASETEN_API_KEY"),
        maxTokens: positiveInt(envValue("DIRECTOR_MAX_TOKENS"), 2400),
        timeoutMs: positiveInt(envValue("DIRECTOR_TIMEOUT_MS"), 30_000),
      },
    ];
  }

  const primary = buildProvider("DIRECTOR", {
    id: "ovh",
    name: "OVH AI",
    baseUrl: DEFAULT_OVH_BASE_URL,
    model: DEFAULT_OVH_MODEL,
    maxTokens: 2400,
    timeoutMs: 30_000,
  });
  // Omni Hub is a fast keyless gateway. It chooses an available free
  // upstream model and reports which model answered in the response.
  const secondary = buildProvider("DIRECTOR_SECONDARY", {
    id: "omni-hub",
    name: "Omni Hub",
    baseUrl: DEFAULT_OMNI_BASE_URL,
    model: DEFAULT_OMNI_MODEL,
    maxTokens: 2400,
    timeoutMs: 15_000,
  });
  // Kilo's free route is a reasoning model: it needs a larger token budget
  // and a longer timeout before it emits the JSON answer.
  const fallback = buildProvider("DIRECTOR_FALLBACK", {
    id: "kilo",
    name: "Kilo",
    baseUrl: DEFAULT_KILO_BASE_URL,
    model: DEFAULT_KILO_MODEL,
    maxTokens: 8000,
    timeoutMs: 90_000,
  });

  return [primary, secondary, fallback];
}

function shortModel(model: string): string {
  const tail = model.split("/").pop() || model;
  return tail === "free" ? model : tail;
}

/**
 * Status for the provider that answered a take. With no source, it reports
 * the primary configured provider. A local take reports the local director.
 */
export function getDirectorStatus(source?: string, model?: string | null): DirectorStatus {
  if (source === "local-director" || model === LOCAL_MODEL_ID) {
    return {
      mode: "local",
      provider: "Local",
      model: LOCAL_MODEL_ID,
      label: "Local director",
    };
  }
  const providers = getDirectorProviders();
  const matched = source ? providers.find((provider) => provider.id === source) : undefined;
  const active = matched ?? providers[0];
  if (active) {
    const activeModel = (matched && model?.trim()) || active.model;
    return {
      mode: "live",
      provider: active.name,
      model: activeModel,
      label: `${active.name} · ${shortModel(activeModel)}`,
    };
  }
  return {
    mode: "local",
    provider: "Local",
    model: LOCAL_MODEL_ID,
    label: "Local director",
  };
}
