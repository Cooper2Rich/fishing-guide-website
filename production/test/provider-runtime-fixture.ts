import { Stripe } from '../src/stripe.ts';
import { Resend } from '../src/resend.ts';
import { squareReader } from '../src/square.ts';
import { createGoogleVerifier } from '../src/google-identity.ts';

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      const provider = new URL(request.url).pathname;
      if (provider === '/stripe') {
        const session = await new Stripe({ key: 'runtime-stripe-key', webhookSecret: 'unused', origin: 'https://preview.example', environment: 'preview' })
          .session('cs_test_runtime', { booking: 'runtime-booking', approval: 'runtime-approval', attempt: 'runtime-attempt', generation: 1, expires: 1_900_003_600_000 });
        if (session.status !== 'open' || session.paid) throw new Error('Unexpected session.');
      } else if (provider === '/resend') {
        const result = await new Resend({ key: 'runtime-mail-key', webhookSecret: 'unused', from: 'test@example.com', tyson: 'owner@example.com',
          testRecipient: 'delivered@resend.dev', origin: 'https://preview.example' }).send(
          JSON.stringify({ from: 'test@example.com', to: ['delivered@resend.dev'], subject: 'Runtime fixture', text: 'Synthetic only' }),
          'mail-00000000-0000-4000-8000-000000000001');
        if (result.kind !== 'sent') throw new Error('Send rejected.');
      } else if (provider === '/square') {
        const value = await squareReader({ APP_ENV: 'preview', PROVIDER_MODE: 'disabled', SQUARE_CATALOG_ENABLED: 'true',
          ASSETS: { fetch: async () => new Response(null, { status: 404 }) }, SQUARE_ACCESS_TOKEN: 'runtime-catalog-key', SQUARE_STORE_ORIGIN: 'https://store.example.com', SQUARE_ONLINE_CHANNEL: 'runtime' }).retrieve('runtime-item');
        if (!value || typeof value !== 'object' || !('object' in value)) throw new Error('Missing catalog object.');
      } else if (provider === '/google') {
        const subject = await createGoogleVerifier()(request.headers.get('X-Test-Token') ?? '', 'runtime-audience', 'runtime-nonce');
        if (subject !== 'runtime-subject') throw new Error('Unexpected subject.');
      } else return new Response(null, { status: 404 });
      return Response.json({ accepted: true });
    } catch {
      return Response.json({ accepted: false }, { status: 502 });
    }
  },
};
