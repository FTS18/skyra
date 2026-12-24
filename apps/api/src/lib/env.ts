import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8787),
  CELESTRAK_CACHE_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  SKYRA_PACK_BASE_URL: z.string().trim().optional(),
  SKYRA_PUBLIC_DATA_DIR: z.string().trim().optional(),
  SKYRA_PACK_CACHE_DIR: z.string().trim().optional(),
  SKYRA_WASM_PKG_DIR: z.string().trim().optional(),
  SKYRA_PACK_LRU_MAX: z.coerce.number().int().min(1).max(4).default(1),
  SKYRA_ENABLED_PACKS: z.string().trim().optional(),
  SKYRA_PUBLISH_SECRET: z.string().trim().min(16).optional(),
  SKYRA_MEDIA_SIGNING_SECRET: z.string().trim().min(16).optional(),
  SKYRA_HASH_SALT: z.string().trim().min(16).optional(),
  TURNSTILE_SECRET_KEY: z.string().trim().min(1).optional(),
  SKYRA_EDGE_KEY: z.string().trim().min(16).optional(),
  AZURE_SOLVER_BASE_URL: z.url().trim().optional(),
  GALLERY_MODERATOR_KEY: z.string().trim().min(16).optional(),
  FIREBASE_PROJECT_ID: z.string().trim().min(1).optional(),
  R2_PUBLIC_BASE_URL: z.url().trim().optional(),
  NASA_API_KEY: z.string().trim().min(1).optional()
});

export type ApiEnv = z.infer<typeof envSchema>;

export function loadEnv(): ApiEnv {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid API environment configuration: ${parsed.error.message}`);
  }
  return parsed.data;
}
