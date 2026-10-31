import type { RuntimeEnv } from './env.ts';

export class PreviewUnavailableError extends Error {}

/** Server-owned operational activation gate; never accepts request data.
 * This checks binding shape only, not persisted administrator provisioning. */
export function googleAuthConfigured(env: RuntimeEnv): boolean {
  return ['preview', 'live'].includes(env.APP_ENV ?? '') && env.GOOGLE_AUTH_ENABLED === 'true'
    && /^[A-Za-z0-9_-]{1,200}\.apps\.googleusercontent\.com$/.test(env.GOOGLE_CLIENT_ID ?? '')
    && /^[A-Za-z0-9_-]{1,255}$/.test(env.GOOGLE_TYSON_SUBJECT ?? '')
    && /^[A-Za-z0-9_-]{1,255}$/.test(env.GOOGLE_COOPER_SUBJECT ?? '')
    && env.GOOGLE_TYSON_SUBJECT !== env.GOOGLE_COOPER_SUBJECT;
}

export function previewConfig(env: RuntimeEnv) {
  // Public launch is independent of the financial adapters and sender gates.
  // Google authentication has its own explicit server-owned activation gate.
  if (!['preview', 'live'].includes(env.APP_ENV ?? '') || env.PROVIDER_MODE !== 'disabled') {
    throw new PreviewUnavailableError();
  }
  return {
    environment: env.APP_ENV,
    providers: {
      google: googleAuthConfigured(env) && env.DB ? 'configured' : 'unavailable',
      stripe: 'unavailable',
      resend: 'unavailable',
      square: 'unavailable',
      printful: 'unavailable',
    },
    sender: 'unavailable',
  } as const;
}
