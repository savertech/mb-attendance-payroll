/** @type {import('next').NextConfig} */
const nextConfig = {
  // Always send the page's metadata in <head>. By default Next streams it into <body> for normal browsers, and Chrome
  // ignores a manifest link there, so it never offers to install the app (iPhone's home-screen tags are lost too).
  htmlLimitedBots: /.*/,
  experimental: {
    serverActions: { bodySizeLimit: "10mb" }, // attendance file uploads
  },
  // Some ZKTeco firmware calls /iclock/cdata.aspx
  async rewrites() {
    return [{ source: "/iclock/:path.aspx", destination: "/iclock/:path" }];
  },
};
export default nextConfig;
