import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  webpack: (config) => {
    // phaser의 package.json "module" 필드가 default export 없는 빌드를 가리켜
    // webpack이 "does not contain a default export" 에러를 내는 문제 회피
    config.resolve.alias = {
      ...config.resolve.alias,
      phaser: path.join(__dirname, "node_modules/phaser/dist/phaser.js"),
    };
    return config;
  },
};

export default nextConfig;
