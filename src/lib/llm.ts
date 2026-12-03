import { generateObject, generateText } from "ai";
import type { z } from "zod";

/**
 * Thin wrapper around the AI SDK so every stage calls the LLM the same way and
 * tests can swap in a fake. Model ids are Vercel AI Gateway ids.
 */
export interface Llm {
  object<T>(args: { model: string; schema: z.ZodType<T>; system: string; prompt: string; name?: string }): Promise<{ object: T; tokens: number }>;
  text(args: { model: string; system: string; prompt: string }): Promise<{ text: string; tokens: number }>;
}

const realLlm: Llm = {
  async object({ model, schema, system, prompt, name }) {
    const res = await generateObject({ model, schema, schemaName: name, system, prompt });
    return { object: res.object as never, tokens: res.usage?.totalTokens ?? 0 };
  },
  async text({ model, system, prompt }) {
    const res = await generateText({ model, system, prompt });
    return { text: res.text, tokens: res.usage?.totalTokens ?? 0 };
  },
};

let current: Llm = realLlm;

export function setLlm(llm: Llm | undefined): void {
  current = llm ?? realLlm;
}

export function llm(): Llm {
  return current;
}
