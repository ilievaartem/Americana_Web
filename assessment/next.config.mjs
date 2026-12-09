import { fileURLToPath } from 'node:url'

const api = process.env.ASSESSMENT_API_URL || 'http://127.0.0.1:3101'

export default {
  basePath: '/english-assessment',
  trailingSlash: true,
  poweredByHeader: false,
  turbopack: { root: import.meta.dirname },
  turbopack: { root: fileURLToPath(new URL('.', import.meta.url)) },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
        { key: 'Referrer-Policy', value: 'no-referrer' },
        { key: 'Permissions-Policy', value: 'camera=(self), microphone=()' },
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
