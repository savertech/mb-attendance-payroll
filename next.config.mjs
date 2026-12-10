/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    serverActions: { bodySizeLimit: "10mb" }, // attendance file uploads
  },
  // Some ZKTeco firmware calls /iclock/cdata.aspx
  async rewrites() {
    return [{ source: "/iclock/:path.aspx", destination: "/iclock/:path" }];
  },
};
export default nextConfig;
