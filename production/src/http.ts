export function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  return Response.json(body, { status, ...(headers ? { headers } : {}) });
}

/** Apply after routing so failures and static assets receive the same boundary. */
export function secureResponse(response: Response, request: Request, options: { nativeForm?: boolean; googleSignIn?: boolean } = {}): Response {
  const headers = new Headers(response.headers);
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  // Native no-cors form POSTs under no-referrer produce Origin:null in Chromium.
  // Keep same-origin Origin verification usable while suppressing external referrers.
  headers.set('Referrer-Policy', options.nativeForm ? 'same-origin' : 'no-referrer');
  // GIS needs the site's origin. Only the fixed, public configured sign-in
  // page may send an origin; workspace, callbacks and token URLs never do.
  if (options.googleSignIn) headers.set('Referrer-Policy', new URL(request.url).protocol === 'https:' ? 'strict-origin-when-cross-origin' : 'origin');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Content-Security-Policy', "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if(new URL(request.url).pathname==='/merch'&&response.headers.get('Content-Type')?.startsWith('text/html'))headers.set('Content-Security-Policy',"default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' https://items-images-production.s3.us-west-2.amazonaws.com; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (options.googleSignIn) headers.set('Content-Security-Policy', "default-src 'none'; style-src 'self' https://accounts.google.com/gsi/style; font-src 'self'; img-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  if (new URL(request.url).protocol === 'https:') {
    headers.set('Strict-Transport-Security', 'max-age=31536000');
  }
  return new Response(request.method === 'HEAD' ? null : response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
