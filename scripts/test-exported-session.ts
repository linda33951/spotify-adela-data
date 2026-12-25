
import { chromium } from "playwright";
import path from "node:path";

async function main() {
  console.log("Launching a new browser with exported Spotify session...");

  const browser = await chromium.launch({
    headless: false
  });

  const context = await browser.newContext({
    storageState: path.resolve("auth/spotify-state.json")
  });

  const page = await context.newPage();

  await page.goto(
    "https://open.spotify.com/playlist/0ETJiN8RMU2IlzagKEwgt7",
    { waitUntil: "domcontentloaded" }
  );

  await page.waitForTimeout(7000);

  console.log("\nPage title:", await page.title());

  const playlistInfo = await page.locator(
    '[data-testid="playlist-tracklist"]'
  ).count();

  const tracks = await page.locator(
    '[data-testid="tracklist-row"]'
  ).count();

  console.log("Playlist container found:", playlistInfo > 0);
  console.log("Currently visible tracks:", tracks);

  const bodyText = await page.locator("body").innerText();

  if (bodyText.includes("Log in")) {
    console.log("WARNING: Spotify may be requesting authentication.");
  }

  await browser.close();
}

main().catch(console.error);
