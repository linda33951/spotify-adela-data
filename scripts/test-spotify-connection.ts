import { chromium } from "playwright";

async function main() {
  console.log("Connecting to your open Chrome browser...");

  const browser = await chromium.connectOverCDP(
    "http://127.0.0.1:9222"
  );

  const contexts = browser.contexts();
  const context = contexts[0];

  if (!context) {
    throw new Error("No browser context found.");
  }

  const pages = context.pages();
  const page = pages[0] || await context.newPage();

  console.log("Connected successfully!");

  console.log("Opening your ADÉLA playlist...");

  await page.goto(
    "https://open.spotify.com/playlist/0ETJiN8RMU2IlzagKEwgt7",
    { waitUntil: "domcontentloaded" }
  );

  await page.waitForTimeout(5000);

  console.log("Page title:", await page.title());
  console.log("Current URL:", page.url());

  const text = await page.locator("body").innerText();

  console.log("\nPlaylist page text (first 1500 characters):");
  console.log(text.slice(0, 1500));

  await browser.close();
}

main().catch(console.error);