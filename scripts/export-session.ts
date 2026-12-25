
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

async function main() {
  console.log("Connecting to your logged-in Chrome...");

  const browser = await chromium.connectOverCDP(
    "http://127.0.0.1:9222"
  );

  const context = browser.contexts()[0];

  if (!context) {
    throw new Error("No browser context found.");
  }

  fs.mkdirSync("auth", { recursive: true });

  const outputPath = path.resolve(
    "auth/spotify-state.json"
  );

  await context.storageState({
    path: outputPath
  });

  console.log("Spotify session exported successfully!");
  console.log("Saved locally to:", outputPath);
  console.log("Keep this file private!");

  await browser.close();
}

main().catch(console.error);
