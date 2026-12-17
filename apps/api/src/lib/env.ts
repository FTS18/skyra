import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  CELESTRAK_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(3600)
});

export type ApiEnv = z.infer<typeof envSchema>;

export function loadEnv(): ApiEnv {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid API environment configuration: ${parsed.error.message}`);
  }
  return parsed.data;
}
