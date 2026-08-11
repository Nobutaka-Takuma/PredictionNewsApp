import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // イベント詳細ページは ISR。再検証は各ページの revalidate で指定する。
  typedRoutes: false,
};

export default nextConfig;
