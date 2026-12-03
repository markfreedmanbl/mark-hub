import { env } from "./env";

/**
 * Model ids are Vercel AI Gateway ids (provider/model). The AI SDK resolves a
 * plain string model id through the Gateway when AI_GATEWAY_API_KEY is set
 * (or automatically on Vercel via OIDC).
 */
export const models = {
  router: () => env().MODEL_ROUTER,
  draft: () => env().MODEL_DRAFT,
  classify: () => env().MODEL_CLASSIFY,
};
