export function json(body: unknown, status = 200, headers?: HeadersInit): Response {
  return Response.json(body, { status, ...(headers ? { headers } : {}) });
}

/** Internal route signal, removed before sending any response to the browser. */
export function stripeCheckoutResponse(response: Response): Response {
  response.headers.set('X-Internal-Stripe-Checkout', 'allowed');
  return response;
}

/** Apply after routing so failures and static assets receive the same boundary. */
export function secureResponse(response: Response, request: Request, options: { nativeForm?: boolean; googleSignIn?: boolean } = {}): Response {
  const headers = new Headers(response.headers);
  const checkoutSignal = headers.get('X-Internal-Stripe-Checkout') === 'allowed';
  headers.delete('X-Internal-Stripe-Checkout');
  const path = new URL(request.url).pathname;
  const styleNonce = headers.get('X-Internal-Google-Style-Nonce') ?? '';
  headers.delete('X-Internal-Google-Style-Nonce');
  const googleSignIn = options.googleSignIn && path === '/guide/login' && ['GET', 'HEAD'].includes(request.method)
    && response.status === 200 && headers.get('Content-Type')?.startsWith('text/html') === true;
  // GIS injects nonce-bearing style elements and dimensions as style attributes.
  // The attribute exception applies only to the configured successful login page.
  const googleStyles = googleSignIn && /^[a-f0-9]{32}$/.test(styleNonce)
    ? ` 'nonce-${styleNonce}' https://accounts.google.com/gsi/style; style-src-attr 'unsafe-inline'`
    : ' https://accounts.google.com/gsi/style';
  let stripeCheckout = checkoutSignal && /^\/private\/payment\/[A-Za-z0-9_-]{1,100}$/.test(path)
    && ['GET', 'HEAD'].includes(request.method) && response.status === 200
    && headers.get('Content-Type')?.startsWith('text/html') === true;
  if (checkoutSignal && /^\/private\/payment\/[A-Za-z0-9_-]{1,100}\/pay$/.test(path)
    && request.method === 'POST' && response.status === 303) {
    try {
      const target = new URL(headers.get('Location') ?? '');
      stripeCheckout = target.origin === 'https://checkout.stripe.com' && !target.username && !target.password;
    } catch { /* Keep the default form policy. */ }
  }
  headers.set('Cache-Control', 'private, no-store');
  headers.set('X-Content-Type-Options', 'nosniff');
  // Native no-cors form POSTs under no-referrer produce Origin:null in Chromium.
  // Keep same-origin Origin verification usable while suppressing external referrers.
  headers.set('Referrer-Policy', options.nativeForm ? 'same-origin' : 'no-referrer');
  // GIS needs the site's origin. Only the fixed, public configured sign-in
  // page may send an origin; workspace, callbacks and token URLs never do.
  if (googleSignIn) headers.set('Referrer-Policy', new URL(request.url).protocol === 'https:' ? 'strict-origin-when-cross-origin' : 'origin');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Content-Security-Policy', "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (path.startsWith('/guide/photos/')) headers.set('Content-Security-Policy', "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' blob:; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (stripeCheckout) headers.set('Content-Security-Policy', headers.get('Content-Security-Policy')! + ' https://checkout.stripe.com');
  if(new URL(request.url).pathname==='/merch'&&response.headers.get('Content-Type')?.startsWith('text/html'))headers.set('Content-Security-Policy',"default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self' https://items-images-production.s3.us-west-2.amazonaws.com; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  if (googleSignIn) headers.set('Content-Security-Policy', `default-src 'none'; style-src 'self'${googleStyles}; font-src 'self'; img-src 'self'; script-src 'self' https://accounts.google.com/gsi/client; frame-src https://accounts.google.com/gsi/; connect-src 'self' https://accounts.google.com/gsi/; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`);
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
