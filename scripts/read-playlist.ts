
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

type Track = {
  id: string;
  name: string;
  artist: string;
  album: string;
};

async function main() {
  const browser = await chromium.connectOverCDP(
    "http://127.0.0.1:9222"
  );

  const context = browser.contexts()[0];
  if (!context) throw new Error("Browser context not found.");

  const page = context.pages()[0];
  if (!page) throw new Error("Spotify tab not found.");

  await page.goto(
    "https://open.spotify.com/playlist/0ETJiN8RMU2IlzagKEwgt7",
    { waitUntil: "domcontentloaded" }
  );

  await page.waitForTimeout(4000);

  const playlist = page.locator(
    '[data-testid="playlist-tracklist"]'
  );

  const tracks = new Map<string, Track>();

  // Find the actual scrollable ancestor of the playlist.
  const scrollInfo = await playlist.evaluate((element) => {
    let parent = element.parentElement;

    while (parent) {
      const style = getComputedStyle(parent);

      if (
        ["auto", "scroll"].includes(style.overflowY) &&
        parent.scrollHeight > parent.clientHeight + 50
      ) {
        return {
          found: true,
          height: parent.scrollHeight,
          visible: parent.clientHeight
        };
      }

      parent = parent.parentElement;
    }

    return {
      found: false,
      height: 0,
      visible: 0
    };
  });

  if (!scrollInfo.found) {
    throw new Error("Could not find playlist scroll container.");
  }

  console.log("Playlist scroll container found!");

  for (let i = 0; i < 40; i++) {
    // Read only rows belonging to the playlist.
    const visibleTracks = await playlist
      .locator('[data-testid="tracklist-row"]')
      .evaluateAll((rows) => {
        return rows.map((row) => {
          const trackLink = row.querySelector(
            'a[href*="/track/"]'
          );

          const artistLink = row.querySelector(
            'a[href*="/artist/"]'
          );

          const albumLink = row.querySelector(
            'a[href*="/album/"]'
          );

          const id = trackLink?.getAttribute("href")
            ?.match(/\/track\/([^/?]+)/)?.[1];

          return {
            id: id || "",
            name: trackLink?.textContent?.trim() || "",
            artist: artistLink?.textContent?.trim() || "",
            album: albumLink?.textContent?.trim() || ""
          };
        });
      });

    for (const track of visibleTracks) {
      if (track.id && track.name) {
        tracks.set(track.id, track);
      }
    }

    console.log(
      `Scroll ${i + 1}: ${tracks.size} / 29 tracks collected`
    );

    // Scroll the actual ancestor of the playlist.
    const position = await playlist.evaluate((element) => {
      let parent = element.parentElement;

      while (parent) {
        const style = getComputedStyle(parent);

        if (
          ["auto", "scroll"].includes(style.overflowY) &&
          parent.scrollHeight > parent.clientHeight + 50
        ) {
          const el = parent as HTMLElement;
          el.scrollTop += 300;

          return {
            top: el.scrollTop,
            max: el.scrollHeight - el.clientHeight
          };
        }

        parent = parent.parentElement;
      }

      return { top: 0, max: 0 };
    });

    await page.waitForTimeout(800);

    if (
      position.top >= position.max &&
      i > 0
    ) {
      await page.waitForTimeout(1200);

      const finalTracks = await playlist
        .locator('[data-testid="tracklist-row"]')
        .evaluateAll((rows) =>
          rows.map((row) => {
            const trackLink = row.querySelector(
              'a[href*="/track/"]'
            );
            const artistLink = row.querySelector(
              'a[href*="/artist/"]'
            );
            const albumLink = row.querySelector(
              'a[href*="/album/"]'
            );

            return {
              id: trackLink?.getAttribute("href")
                ?.match(/\/track\/([^/?]+)/)?.[1] || "",
              name: trackLink?.textContent?.trim() || "",
              artist: artistLink?.textContent?.trim() || "",
              album: albumLink?.textContent?.trim() || ""
            };
          })
        );

      for (const track of finalTracks) {
        if (track.id && track.name) {
          tracks.set(track.id, track);
        }
      }

      break;
    }
  }

  const result = [...tracks.values()];

  fs.mkdirSync("data", { recursive: true });

  fs.writeFileSync(
    path.resolve("data/playlist-test.json"),
    JSON.stringify(result, null, 2),
    "utf8"
  );

  console.log("\n================================");
  console.log("PLAYLIST COLLECTION COMPLETE");
  console.log("================================");
  console.log("Unique tracks:", result.length);
  console.log("Expected tracks: 29");
  console.log("Saved: data/playlist-test.json");

  if (result.length !== 29) {
    console.log("WARNING: Track count does not match!");
  }

  await browser.close();
}

main().catch(console.error);
