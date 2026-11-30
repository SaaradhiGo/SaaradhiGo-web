const { securityHeaders } = require('./security-headers');

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,

  // 29 Nov (Railway right-sizing): a standalone server (.next/standalone/server.js) holds only the
  // files the app imports, so it starts with far less memory than `next start`. Railway runs
  // `node --max-old-space-size=512 .next/standalone/server.js`; scripts/standalone-assets.mjs copies
  // public/ and .next/static beside it after the build. The tracing root is this app, not a parent
  // folder that happens to hold another lockfile.
  output: 'standalone',
  outputFileTracingRoot: __dirname,

  // CSP, HSTS, framing, referrer and sniffing rules on every route (AUDIT
  // 27.78, M4). What the CSP allows, and why, is in security-headers.js.
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders() },
      // The console is never indexed: robots.txt alone still lets a linked URL appear in results.
      { source: '/design', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }] },
      { source: '/ops/:path*', headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }] },
      // 20 Nov: nothing on the console's own host is ever indexed.
      { source: '/:path*', has: [{ type: 'host', value: 'admin.saaradhigo.com' }], headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }] },
      // 17 Nov: the signed-in rider and driver areas too (the driver's public sign-up stays indexable).
      ...['/rider/:path*', '/driver', '/driver/(documents|earnings|payouts|profile|ready|setup|support|trips)/:path*']
        .map((source) => ({ source, headers: [{ key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' }] })),
    ];
  },
  // The backend serves all data via the existing REST API; we run as a
  // pure SPA-style client app, no server-side data fetching for now.
  // Switch to next-auth + server components in a later phase once we
  // need session-based access controls.
  // THE FALLBACK IS LOCALHOST, NOT A PUBLIC HOSTNAME.
  //
  // It used to be `https://dev.api.saaradhigo.in/api/v1`, which resolves
  // (16.112.4.47) but does not answer on 443 -- so a build that forgot to
  // set the variable produced a site that looked configured and silently
  // failed every request against a dead host. Falling back to the local
  // backend makes that mistake obvious on the machine that made it, and
  // matches what `src/lib/api.ts` already defaults to.
  //
  // The production target is https://api.saaradhigo.com/api/v1. It is NOT
  // the default here, and must not become one until that hostname exists:
  // a default pointing at a host that does not resolve is the same trap in
  // a new domain. QA and production both set the variable explicitly.
  // THE OPTIMISER PRODUCES THE MODERN FORMATS; THE REPOSITORY DOES NOT.
  //
  // `public/photography` holds one JPEG master per slot at 2400x1600. Next
  // re-encodes per request to AVIF first, then WebP, then the original, and
  // picks a width from the list below by what the `sizes` attribute asks
  // for. Committing a pre-built pyramid of AVIF and WebP at a dozen widths
  // would duplicate exactly this, double the repository and go stale the
  // first time a breakpoint moves.
  //
  // AVIF is listed before WebP so a browser that takes both gets the
  // smaller one -- typically 30-50% under WebP on these photographs.
  //
  // The cache TTL is long because these files are content, not config: a
  // changed photograph gets a changed path, not a changed byte at the same
  // path.
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [320, 390, 640, 768, 1024, 1280, 1600, 1920, 2400],
    imageSizes: [96, 160, 240, 360, 480],
    minimumCacheTTL: 60 * 60 * 24 * 30,
  },

  env: {
    // The role cookie's signing key when the deployment sets no
    // WEB_SESSION_SECRET: fresh per build, read only by server code
    // (src/lib/session/cookie.ts, `server-only`).
    SG_BUILD_SESSION_KEY: process.env.WEB_SESSION_SECRET
      ? ''
      : require('node:crypto').randomBytes(48).toString('base64url'),
    NEXT_PUBLIC_API_BASE_URL:
      process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:8000/api/v1',
  },

  // THE SIGN-IN PREVIEW STRIP IS COMPILED OUT, NOT HIDDEN.
  //
  // `app/login/LoginPreview.tsx` lets a reviewer reach every sign-in state
  // with `?preview=`. A build made without NEXT_PUBLIC_CONSOLE_PREVIEW=true
  // (production; also CI) must contain no trace of it. A dead `if` around
  // the import was not enough: the bundler still emitted the chunk and its
  // stylesheet. So the module itself is swapped for an empty stub at
  // resolve time, and the real file never enters the graph.
  // scripts/check-no-preview.mjs searches the output to prove it.
  webpack(config, { webpack }) {
    if (process.env.NEXT_PUBLIC_CONSOLE_PREVIEW !== 'true') {
      config.plugins.push(
        new webpack.NormalModuleReplacementPlugin(
          /[\/]LoginPreview$/,
          (resource) => {
            resource.request = resource.request.replace(/LoginPreview$/, 'LoginPreview.off');
          },
        ),
      );
    }
    return config;
  },
};

module.exports = nextConfig;
