/** @type {import('next').NextConfig} */
const nextConfig = {
  // Mistyped "We buy" addresses, on both sites (the destination keeps the
  // host, so theephemeralstate.com/webuy lands on its own /we-buy).
  async redirects() {
    return [
      { source: '/:slug(webuy|we_buy|webuys|we-buys|WeBuy|Webuy|WEBUY|We-Buy|WE-BUY)', destination: '/we-buy', permanent: false },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '**.ebayimg.com' },
      { protocol: 'https', hostname: '**.poshmarkimg.com' },
      { protocol: 'https', hostname: '**.poshmark.com' },
      { protocol: 'https', hostname: '**.mercdn.net' },
      { protocol: 'https', hostname: '**.etsystatic.com' },
      { protocol: 'https', hostname: '**.depopimages.com' },
      { protocol: 'https', hostname: '**.whatnot.com' },
    ],
  },
};

export default nextConfig;
