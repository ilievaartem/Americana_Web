const api = process.env.ASSESSMENT_API_URL || 'http://127.0.0.1:3101'

// Next.js needs inline scripts and MediaPipe compiles WebAssembly. Everything else is limited to this origin.
const policy = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'${process.env.NODE_ENV === 'development' ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:", "connect-src 'self'",
  "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
].join('; ')

export default {
  basePath: '/english-assessment',
  trailingSlash: true,
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  experimental: {
    proxyTimeout: 245_000,
    proxyClientMaxBodySize: '1500kb',
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Content-Security-Policy', value: policy },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=()' },
      ],
    }]
  },
  async rewrites() {
    return [{
      source: '/api/:path*/',
      destination: api + '/api/:path*',
    }]
  },
}
