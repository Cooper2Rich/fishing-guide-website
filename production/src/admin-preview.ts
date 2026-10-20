/** Account setup deployment: public bookings/payments remain unavailable.
 * This entry point deliberately exports no scheduled work. */
import worker from './index.ts';
import type { RuntimeEnv } from './env.ts';
import { secureResponse } from './http.ts';

export function preparationPage() {
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Tyson Rich Outdoors</title><link rel="stylesheet" href="/assets/site.css"><main class="container"><h1>Tyson Rich Outdoors</h1><p>Our website is being prepared. For trip information, call <a href="tel:+19032863878">(903) 286-3878</a>.</p><p><a href="/guide/login">Administrator sign-in</a></p></main></html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

export default {
  async fetch(request: Request, env: RuntimeEnv): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === '/guide' || path.startsWith('/guide/') || path.startsWith('/assets/') || path === '/api/health') {
      return worker.fetch(request, env);
    }
    return secureResponse(preparationPage(), request);
  },
};
