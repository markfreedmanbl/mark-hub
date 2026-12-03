import type { NextConfig } from "next";
import { withWorkflow } from "workflow/next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  serverExternalPackages: ["googleapis", "@notionhq/client"],
};

export default withWorkflow(nextConfig);
