import { generateAiTurn } from "@/lib/ai-director";
import { getDirectorConfig } from "@/lib/director-config";
import { generateLocalTurn } from "@/lib/local-director";
import type { DirectorContextMessage, GeneratedTurn } from "@/lib/types";

export async function generateTurn(context: DirectorContextMessage[]): Promise<GeneratedTurn> {
  const config = getDirectorConfig();

  if (!config.apiKey) {
    return generateLocalTurn(context);
  }

  try {
    return await generateAiTurn(context);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[director] Live AI director failed; using local director. ${message}`);
    const local = generateLocalTurn(context);
    return {
      ...local,
      notice: "Live AI was unavailable, so Muse composed this take with the local director.",
    };
  }
}
