import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // イベント詳細ページは ISR。再検証は revalidate で個別に指定する。
  experimental: {
    typedRoutes: false,
  },
};

export default nextConfig;
