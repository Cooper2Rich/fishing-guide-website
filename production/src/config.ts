import type { RuntimeEnv } from './env.ts';

export class PreviewUnavailableError extends Error {}

export function previewConfig(env: RuntimeEnv) {
  // Live adapters, sender and identities require implementation and launch gates.
  // Merely supplying a key or changing a variable cannot activate a provider.
  if (env.APP_ENV !== 'preview' || env.PROVIDER_MODE !== 'disabled') {
    throw new PreviewUnavailableError();
  }
  return {
    environment: 'preview',
    providers: {
      google: 'unavailable',
      stripe: 'unavailable',
      resend: 'unavailable',
      square: 'unavailable',
      printful: 'unavailable',
    },
    sender: 'unavailable',
  } as const;
}
