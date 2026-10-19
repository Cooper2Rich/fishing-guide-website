/** Public, non-secret switches. Missing or unexpected values fail closed. */
export interface RuntimeEnv {
  APP_ENV?: string;
  PROVIDER_MODE?: string;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

/** Preview binding names are intentionally absent from the live environment. */
export interface Env extends RuntimeEnv {
  DB: D1Database;
  MEDIA: R2Bucket;
}
