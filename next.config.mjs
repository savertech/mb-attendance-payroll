/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ["node-zklib"], // LAN pull opens sockets to devices; load it from node_modules as is
  experimental: {
    serverActions: { bodySizeLimit: "10mb" }, // attendance file uploads
  },
  // Some ZKTeco firmware calls /iclock/cdata.aspx
  async rewrites() {
    return [{ source: "/iclock/:path.aspx", destination: "/iclock/:path" }];
  },
};
export default nextConfig;
