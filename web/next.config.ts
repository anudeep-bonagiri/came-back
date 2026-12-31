import type { NextConfig } from 'next';

// The dev badge sat on top of the page's own link in the corner. Errors still show.
const nextConfig: NextConfig = {
  devIndicators: false,
};

export default nextConfig;
