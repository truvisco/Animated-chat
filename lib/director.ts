import { generateAiTurn } from "@/lib/ai-director";
import { getDirectorProviders } from "@/lib/director-config";
import { generateLocalTurn } from "@/lib/local-director";
import type { DirectorContextMessage, GeneratedTurn } from "@/lib/types";

export async function generateTurn(context: DirectorContextMessage[]): Promise<GeneratedTurn> {
  const providers = getDirectorProviders();

  for (const provider of providers) {
    try {
      return await generateAiTurn(context, provider);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[director] Live AI provider ${provider.id} failed; trying next. ${message}`);
    }
  }

  const local = generateLocalTurn(context);
  return {
    ...local,
    ...(providers.length > 0
      ? { notice: "Live AI was unavailable, so Muse composed this take with the local director." }
      : {}),
  };
}
