/** @type {import('next').NextConfig} */
const nextConfig = {
  allowedDevOrigins: ["192.168.1.9"],
  // Keep Turbopack rooted on this project (avoids picking up a parent package-lock.json)
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
