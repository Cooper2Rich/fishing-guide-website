import { createGoogleVerifier } from '../src/google-identity.ts';

export default {
  async fetch(request: Request): Promise<Response> {
    try {
      const provider = new URL(request.url).pathname;
      if (provider === '/google') {
        const subject = await createGoogleVerifier()(request.headers.get('X-Test-Token') ?? '', 'runtime-audience', 'runtime-nonce');
        if (subject !== 'runtime-subject') throw new Error('Unexpected subject.');
      } else return new Response(null, { status: 404 });
      return Response.json({ accepted: true });
    } catch {
      return Response.json({ accepted: false }, { status: 502 });
    }
  },
};
