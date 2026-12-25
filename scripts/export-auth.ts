
import { chromium } from "playwright";
import path from "node:path";
import fs from "node:fs";

async function main() {
  const profileDirectory = path.resolve("auth/edge-profile");

  fs.mkdirSync(profileDirectory, { recursive: true });

  console.log("Launching Microsoft Edge with a persistent profile...");

  const context = await chromium.launchPersistentContext(
    profileDirectory,
    {
      channel: "msedge",
      headless: false,
      viewport: { width: 1366, height: 768 }
    }
  );

  const page = context.pages()[0] || await context.newPage();

  console.log("Opening Spotify...");

  await page.goto("https://open.spotify.com/", {
    waitUntil: "domcontentloaded"
  });

  console.log("Log in to Spotify.");
  console.log("Once logged in, return here and press Enter.");

  await new Promise<void>((resolve) => {
    process.stdin.once("data", () => resolve());
  });

  console.log("Your persistent browser profile is saved.");
  console.log("Location:", profileDirectory);

  await context.close();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
