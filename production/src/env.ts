/** Public, non-secret switches. Missing or unexpected values fail closed. */
export interface RuntimeEnv {
  APP_ENV?: string;
  TESTIMONIALS_ENABLED?: string;
  PROVIDER_MODE?: string;
  INTAKE_SECRET?: string;
  MANAGED_INTAKE_ENABLED?: string;
  CUSTOMER_ACCESS_SECRET?: string;
  GOOGLE_AUTH_ENABLED?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_TYSON_SUBJECT?: string;
  GOOGLE_COOPER_SUBJECT?: string;
  SQUARE_DASHBOARD_URL?: string;
  SQUARE_STORE_ORIGIN?: string;
  SQUARE_ONLINE_CHANNEL?: string;
  SQUARE_FULFILLMENT_PROOF?: string;
  PRINTFUL_DASHBOARD_URL?: string;
  STRIPE_DASHBOARD_URL?: string;
  DB?: D1Database;
  MEDIA?: R2Bucket;
  ASSETS: { fetch(request: Request): Promise<Response> };
}

/** Preview binding names are intentionally absent from the live environment. */
export interface Env extends RuntimeEnv {
  DB: D1Database;
  MEDIA: R2Bucket;
}
