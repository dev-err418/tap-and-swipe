import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

const noTransformHeaders = [
  {
    key: "Cache-Control",
    value: "private, no-transform",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "yt3.googleusercontent.com" },
      { protocol: "https", hostname: "lh3.googleusercontent.com" },
      { protocol: "https", hostname: "appsprint.app" },
      { protocol: "https", hostname: "postback.sh" },
      { protocol: "https", hostname: "is1-ssl.mzstatic.com" },
    ],
  },
  async headers() {
    return [
      {
        source: "/draft/:id",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
      {
        source: "/:path(guests|community-icons|screenshots)/:file*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=31536000, immutable",
          },
        ],
      },
      {
        source: "/privacy",
        headers: noTransformHeaders,
      },
      {
        source: "/case-studies/:path*",
        headers: noTransformHeaders,
      },
      {
        source: "/:app(versy|glow|divvy|netpay|lua|notify|postiz)/:path*",
        headers: noTransformHeaders,
      },
      {
        source: "/community/:path*",
        headers: noTransformHeaders,
      },
      {
        source: "/join-discord",
        headers: noTransformHeaders,
      },
      {
        source: "/(.*)",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          ...(isProd
            ? [
                {
                  key: "Content-Security-Policy",
                  value: [
                    "default-src 'self'",
                    "script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com",
                    "style-src 'self' 'unsafe-inline'",
                    "img-src 'self' data: blob: https://yt3.googleusercontent.com https://lh3.googleusercontent.com https://img.youtube.com https://cdn.discordapp.com https://www.google.com https://appsprint.app https://postback.sh https://is1-ssl.mzstatic.com",
                    "media-src 'self' https://assets.whop.com https://*.r2.dev https://videos.tap-and-swipe.com",
                    "font-src 'self'",
                    "connect-src 'self' https://challenges.cloudflare.com",
                    "frame-src https://www.youtube.com https://www.youtube-nocookie.com https://challenges.cloudflare.com https://cal.com",
                    "object-src 'none'",
                    "base-uri 'self'",
                    "form-action 'self' https://claude.ai https://claude.com",
                    "frame-ancestors 'none'",
                    "upgrade-insecure-requests",
                  ].join("; "),
                },
              ]
            : []),
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/draft/:id",
        destination: "/drafts/:id",
      },
      {
        source: "/.well-known/llms.txt",
        destination: "/llms.txt",
      },
    ];
  },
  async redirects() {
    return [
      ...(isProd ? [
        { source: "/analytics", missing: [{type:"header" as const, key:"x-versy-pulse"}],
          destination:"https://analytics.versyapp.com/", permanent:false },
        { source: "/meta-ads", missing: [{type:"header" as const, key:"x-versy-pulse"}],
          destination:"https://analytics.versyapp.com/meta-ads", permanent:false },
        { source: "/reel-radar", missing: [{type:"header" as const, key:"x-versy-pulse"}],
          destination:"https://analytics.versyapp.com/reel-radar", permanent:false },
        { source: "/content", missing: [{type:"header" as const, key:"x-versy-pulse"}],
          destination:"https://analytics.versyapp.com/content", permanent:false },
        { source: "/login", has: [{type:"query" as const, key:"redirect", value:"analytics"}],
          destination:"https://analytics.versyapp.com/", permanent:false },
        { source: "/api/auth/discord", has: [{type:"query" as const, key:"redirect", value:"analytics"}],
          destination:"https://analytics.versyapp.com/api/auth/discord", permanent:false },
      ] : []),
      { source: "/community", destination: "https://appsprint.app/community", permanent: true },
      { source: "/community/privacy", destination: "https://appsprint.app/community/privacy", permanent: true },
      { source: "/community/:page(tos|terms)", destination: "https://appsprint.app/community/terms", permanent: true },
      { source: "/community/login", destination: "https://appsprint.app/community/auth", permanent: true },
      { source: "/community/:page(auth|connect|checkout)", destination: "https://appsprint.app/community/:page", permanent: true },
      { source: "/community/learn/:path*", destination: "https://appsprint.app/community/learn/:path*", permanent: true },

      // Member course moved to AppSprint. Operations routes remain local.
      { source: "/learn", destination: "https://appsprint.app/community/learn", permanent: true },
      { source: "/learn/:page(calendar|earn|community)", destination: "https://appsprint.app/community/learn/classroom", permanent: true },
      { source: "/learn/classroom/weekly-calls", destination: "https://appsprint.app/community/learn/classroom", permanent: true },
      { source: "/learn/weekly-calls", destination: "https://appsprint.app/community/learn/classroom", permanent: true },
      { source: "/learn/classroom/:rest*", destination: "https://appsprint.app/community/learn/classroom/:rest*", permanent: true },
      { source: "/learn/:slug(getting-started|find-your-idea|design|build|build-with-boilerplate|monetize|launch-and-grow|scaling|weekly-calls)", destination: "https://appsprint.app/community/learn/classroom/:slug", permanent: true },

      // Poky replaced the legacy GLP-1 product pages.
      {
        source: "/glp-1",
        destination: "https://trypoky.app",
        permanent: true,
      },
      {
        source: "/glp-1/privacy",
        destination: "https://trypoky.app/privacy",
        permanent: true,
      },
      {
        source: "/glp-1/terms",
        destination: "https://trypoky.app/terms",
        permanent: true,
      },
      {
        source: "/glp-1/contact",
        destination: "https://trypoky.app/support",
        permanent: true,
      },
      // Legacy community landing URLs go directly to AppSprint.
      {
        source: "/app-sprint-community",
        destination: "https://appsprint.app/community",
        permanent: true,
      },
      {
        source: "/app-sprint-community/privacy",
        destination: "https://appsprint.app/community/privacy",
        permanent: true,
      },
      {
        source: "/app-sprint-community/tos",
        destination: "https://appsprint.app/community/terms",
        permanent: true,
      },
      {
        source: "/app-sprint",
        destination: "https://appsprint.app/community",
        permanent: true,
      },
      {
        source: "/quiz",
        destination: "/join",
        permanent: true,
      },
      // Old roadmap URLs → /learn
      {
        source: "/app-sprint-community/roadmap/:slug*",
        destination: "https://appsprint.app/community/learn/classroom/:slug*",
        permanent: true,
      },
      {
        source: "/app-sprint-community/roadmap",
        destination: "https://appsprint.app/community/learn/classroom",
        permanent: true,
      },
      {
        source: "/app-sprint/roadmap/:slug*",
        destination: "https://appsprint.app/community/learn/classroom/:slug*",
        permanent: true,
      },
      {
        source: "/app-sprint/roadmap",
        destination: "https://appsprint.app/community/learn/classroom",
        permanent: true,
      },
      {
        source: "/aso",
        destination: "https://appsprint.app/aso",
        permanent: true,
      },
      {
        source: "/stories",
        destination: "/episodes",
        permanent: true,
      },
      {
        source: "/stories/:slug",
        destination: "/episodes/:slug",
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
