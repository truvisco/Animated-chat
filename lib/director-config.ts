import type { DirectorStatus } from "@/lib/types";

export const DEFAULT_BASETEN_BASE_URL = "https://inference.baseten.co/v1";
export const DEFAULT_BASETEN_MODEL = "zai-org/GLM-5.3";
export const LOCAL_MODEL_ID = "muse-local-v1";

export type DirectorConfig = {
  apiKey: string | null;
  baseUrl: string;
  model: string;
};

export function getDirectorConfig(): DirectorConfig {
  const apiKey = process.env.BASETEN_API_KEY?.trim() || null;
  const baseUrl = (process.env.BASETEN_BASE_URL?.trim() || DEFAULT_BASETEN_BASE_URL).replace(/\/+$/, "");
  const model = process.env.BASETEN_MODEL?.trim() || DEFAULT_BASETEN_MODEL;
  return { apiKey, baseUrl, model };
}

export function getDirectorStatus(): DirectorStatus {
  const config = getDirectorConfig();
  if (config.apiKey) {
    const shortModel = config.model.split("/").pop() || config.model;
    return {
      mode: "live",
      provider: "Baseten",
      model: config.model,
      label: `Baseten · ${shortModel}`,
    };
  }
  return {
    mode: "local",
    provider: "Local",
    model: LOCAL_MODEL_ID,
    label: "Local director",
  };
}
