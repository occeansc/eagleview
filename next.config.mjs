import { readFileSync } from 'node:fs'

// package.json is the only place the version lives; lib/version.ts reads this.
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

const nextConfig = {
  poweredByHeader: false,
  env: { NEXT_PUBLIC_APP_VERSION: version },
  reactStrictMode: true,

  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options',    value: 'nosniff'           },
          { key: 'X-Frame-Options',            value: 'DENY'              },
          { key: 'X-XSS-Protection',           value: '1; mode=block'     },
          { key: 'Referrer-Policy',            value: 'strict-origin-when-cross-origin' },
        ],
      },
    ]
  },
}

export default nextConfig
