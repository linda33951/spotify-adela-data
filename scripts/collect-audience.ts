
import { chromium } from "playwright";
import path from "node:path";
import fs from "node:fs/promises";

const ARTIST_ID = "2qanRMyA5bNuTvz1dK45OP";
const ARTIST_URL = `https://open.spotify.com/artist/${ARTIST_ID}`;

const AUDIENCE_FILE = path.resolve(
  "website/public/data/audience.json"
);

const HISTORY_FILE = path.resolve(
  "website/public/data/audience-history.json"
);

interface TopCity {
  city: string;
  country: string;
  numberOfListeners: number;
  region: string;
}

interface AudienceStats {
  followers: number;
  monthlyListeners: number;
  worldRank: number;
  topCities: {
    items: TopCity[];
  };
}

interface AudienceRecord {
  date: string;
  monthlyListeners: number;
  followers: number;
  monthlyListenersChange: number | null;
  followersChange: number | null;
}

interface AudienceHistory {
  artistId: string;
  records: AudienceRecord[];
}

function getArgentinaDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function calculateChange(
  current: number,
  previous: number | undefined
): number | null {
  if (previous === undefined || previous <= 0) {
    return null;
  }

  return Number(
    (((current - previous) / previous) * 100).toFixed(2)
  );
}

async function main() {
  console.log("==================================");
  console.log("ADÉLA AUDIENCE COLLECTOR");
  console.log("==================================\n");

  const browser = await chromium.launch({
    headless: true
  });

  try {
    const context = await browser.newContext({
      storageState: path.resolve("auth/spotify-state.json")
    });

    const page = await context.newPage();

    console.log("Opening ADÉLA's Spotify artist page...");

    // Listen for Spotify's artist overview request.
    const audienceResponsePromise = page.waitForResponse(
      response => {
        if (
          response.request().method() !== "POST" ||
          !response.url().includes("api-partner.spotify.com")
        ) {
          return false;
        }

        try {
          const body = JSON.parse(
            response.request().postData() || "{}"
          );

          return body.operationName === "queryArtistOverview";
        } catch {
          return false;
        }
      },
      { timeout: 60000 }
    );

    await page.goto(ARTIST_URL, {
      waitUntil: "domcontentloaded",
      timeout: 60000
    });

    const response = await audienceResponsePromise;

    if (!response.ok()) {
      throw new Error(
        `Spotify returned HTTP ${response.status()}`
      );
    }

    const payload = await response.json();

    const stats: AudienceStats | undefined =
      payload?.data?.artistUnion?.stats;

    if (
      !stats ||
      typeof stats.monthlyListeners !== "number" ||
      typeof stats.followers !== "number"
    ) {
      throw new Error(
        "Spotify's response did not contain valid audience statistics."
      );
    }

    const date = getArgentinaDate();
    const updatedAt = new Date().toISOString();

    const topCities = stats.topCities?.items || [];

    const audienceData = {
      artistId: ARTIST_ID,
      updatedAt,
      date,
      monthlyListeners: stats.monthlyListeners,
      followers: stats.followers,
      worldRank: stats.worldRank ?? null,
      topCities
    };

    console.log("\nAudience data retrieved:");
    console.log(
      "Monthly listeners:",
      stats.monthlyListeners.toLocaleString("en-US")
    );
    console.log(
      "Followers:",
      stats.followers.toLocaleString("en-US")
    );
    console.log("World rank:", stats.worldRank);
    console.log("Top cities:", topCities.length);

    await fs.mkdir(
      path.dirname(AUDIENCE_FILE),
      { recursive: true }
    );

    await fs.writeFile(
      AUDIENCE_FILE,
      JSON.stringify(audienceData, null, 2) + "\n",
      "utf8"
    );

    // Load existing audience history.
    let history: AudienceHistory = {
      artistId: ARTIST_ID,
      records: []
    };

    try {
      const existing = await fs.readFile(
        HISTORY_FILE,
        "utf8"
      );

      const parsed = JSON.parse(existing);

      if (Array.isArray(parsed.records)) {
        history = {
          artistId: ARTIST_ID,
          records: parsed.records
        };
      }
    } catch {
      console.log("No previous audience history found.");
    }

    // Find the latest record from an earlier date.
    const previousRecord = history.records
      .filter(record => record.date < date)
      .sort((a, b) => b.date.localeCompare(a.date))[0];

    const newRecord: AudienceRecord = {
      date,
      monthlyListeners: stats.monthlyListeners,
      followers: stats.followers,
      monthlyListenersChange: calculateChange(
        stats.monthlyListeners,
        previousRecord?.monthlyListeners
      ),
      followersChange: calculateChange(
        stats.followers,
        previousRecord?.followers
      )
    };

    // Update today's record instead of creating duplicates.
    const existingIndex = history.records.findIndex(
      record => record.date === date
    );

    if (existingIndex >= 0) {
      history.records[existingIndex] = newRecord;
      console.log("\nUpdated today's existing history record.");
    } else {
      history.records.push(newRecord);
      console.log("\nAdded a new daily history record.");
    }

    history.records.sort(
      (a, b) => a.date.localeCompare(b.date)
    );

    await fs.writeFile(
      HISTORY_FILE,
      JSON.stringify(history, null, 2) + "\n",
      "utf8"
    );

    console.log("\n==================================");
    console.log("AUDIENCE COLLECTION COMPLETE");
    console.log("==================================");
    console.log("Updated:", AUDIENCE_FILE);
    console.log("Updated:", HISTORY_FILE);
    console.log("Date:", date);

  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error("\nAUDIENCE COLLECTION FAILED:");
  console.error(error);
  process.exitCode = 1;
});
