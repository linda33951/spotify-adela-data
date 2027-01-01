
import { chromium, type Page, type Response } from "playwright";
import fs from "node:fs";
import path from "node:path";

interface SpotifyTrack {
  id: string;
  name: string;
}

interface CountryFilter {
  code: string;
  readableName: string;
}

interface ChartTrack {
  id: string;
  name: string;
  artwork: string;
  rank: number;
  previousRank: number;
  peakRank: number;
  appearances: number;
  streams: number;
}

interface CountryResult {
  country: string;
  code: string;
  status: "success" | "failed" | "unavailable";
  tracks: ChartTrack[];
  error?: string;
}

interface Snapshot {
  date: string;
  countries: Record<string, CountryResult>;
}

interface CoverageData {
  artistId: string;
  updatedAt: string;
  countriesAvailable: CountryFilter[];
  snapshots: Snapshot[];
}

class SpotifyResponseError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
    this.name = "SpotifyResponseError";
  }
}

const ARTIST_ID = "2qanRMyA5bNuTvz1dK45OP";

const CHARTS_BASE =
  "https://charts.spotify.com/charts/view/regional-";

const PLAYLIST_FILE = "data/playlist.json";
const OUTPUT_FILE = "data/chart-coverage.json";
const WEBSITE_OUTPUT = "website/public/data/chart-coverage.json";

const MAX_RETRIES = 4;
const COUNTRY_DELAY_MS = 3000;
const RETRY_BASE_MS = 30000;

function readJson<T>(file: string): T {
  return JSON.parse(fs.readFileSync(file, "utf8")) as T;
}

function saveJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), "utf8");
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getTrackId(uri: string): string {
  return uri.split(":").pop() ?? "";
}

async function captureChart(
  page: Page,
  countryCode: string
): Promise<any> {
  const alias = `regional-${countryCode.toLowerCase()}-daily`;

  const responsePromise: Promise<Response> = page.waitForResponse(
    response =>
      response.url().includes(alias) &&
      response.url().includes("charts-spotify-com-service"),
    { timeout: 60000 }
  );

  await page.goto(
    `${CHARTS_BASE}${countryCode.toLowerCase()}-daily/latest`,
    {
      waitUntil: "domcontentloaded",
      timeout: 60000
    }
  );

  const response = await responsePromise;

  if (!response.ok()) {
    throw new SpotifyResponseError(
      `Spotify returned HTTP ${response.status()}`,
      response.status()
    );
  }

  try {
    return await response.json();
  } catch {
    throw new Error("Spotify returned invalid JSON.");
  }
}

async function captureChartWithRetries(
  page: Page,
  countryCode: string
): Promise<any> {
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await captureChart(page, countryCode);
    } catch (error) {
      const isRateLimited =
        error instanceof SpotifyResponseError &&
        error.status === 429;

      if (!isRateLimited || attempt === MAX_RETRIES - 1) {
        throw error;
      }

      const delay = RETRY_BASE_MS * Math.pow(2, attempt);

      console.log(
        `  Rate limited. Waiting ${Math.round(delay / 1000)} seconds before retry ${attempt + 2}/${MAX_RETRIES}...`
      );

      await sleep(delay);
    }
  }

  throw new Error("Chart request failed after all retries.");
}

function getChartEntries(chart: any): any[] | null {
  if (Array.isArray(chart?.entries)) {
    return chart.entries;
  }

  const oldEntries =
    chart?.displayChart?.chartMetadata?.dimensions?.entries;

  if (Array.isArray(oldEntries)) {
    return oldEntries;
  }

  return null;
}

function extractTracks(
  chart: any,
  artistTrackIds: Set<string>
): ChartTrack[] {
  const entries = getChartEntries(chart);

  if (!entries) {
    throw new Error("Spotify chart entries were not found.");
  }

  const results: ChartTrack[] = [];

  for (const entry of entries) {
    const metadata = entry?.trackMetadata;
    const stats = entry?.chartEntryData;

    if (!metadata || !stats) {
      continue;
    }

    const id = getTrackId(metadata.trackUri ?? "");

    if (!artistTrackIds.has(id)) {
      continue;
    }

    results.push({
      id,
      name: metadata.trackName ?? "Unknown track",
      artwork: metadata.displayImageUri ?? "",
      rank: Number(stats.currentRank ?? 0),
      previousRank: Number(stats.previousRank ?? 0),
      peakRank: Number(stats.peakRank ?? 0),
      appearances: Number(stats.appearancesOnChart ?? 0),
      streams: Number(stats.rankingMetric?.value ?? 0)
    });
  }

  return results;
}

function saveDebugResponse(
  countryCode: string,
  chart: any
): void {
  saveJson(`data/chart-debug-${countryCode}.json`, {
    countryCode,
    capturedAt: new Date().toISOString(),
    rootKeys:
      chart && typeof chart === "object"
        ? Object.keys(chart)
        : [],
    response: chart
  });
}

async function main(): Promise<void> {
  console.log("Starting ADÉLA chart collection...");

  if (!fs.existsSync("auth/spotify-state.json")) {
    throw new Error("Spotify session file is missing.");
  }

  if (!fs.existsSync(PLAYLIST_FILE)) {
    throw new Error(`Playlist file not found: ${PLAYLIST_FILE}`);
  }

  const playlist = readJson<any>(PLAYLIST_FILE);

  const artistTrackIds = new Set<string>(
    (playlist.tracks as SpotifyTrack[]).map(track => track.id)
  );

  if (artistTrackIds.size === 0) {
    throw new Error("No track IDs found in playlist.json.");
  }

  const browser = await chromium.launch({ headless: true });

  const context = await browser.newContext({
    storageState: "auth/spotify-state.json"
  });

  const page = await context.newPage();

  try {
    console.log("Loading Global Spotify Charts...");

    const globalChart = await captureChartWithRetries(
      page,
      "GLOBAL"
    );

    const filters: CountryFilter[] =
      globalChart.countryFilters ?? [];

    const countries = filters.filter(
      country =>
        country.code !== "GLOBAL" &&
        country.code.length === 2
    );

    if (countries.length === 0) {
      throw new Error("Spotify did not provide a country list.");
    }

    const date =
      globalChart.displayChart?.date ??
      new Date().toISOString().slice(0, 10);

    console.log(`Found ${countries.length} countries.`);
    console.log(`Global chart date: ${date}`);

    let previous: CoverageData | undefined;

    if (fs.existsSync(OUTPUT_FILE)) {
      previous = readJson<CoverageData>(OUTPUT_FILE);
    }

    const existingSnapshots = previous?.snapshots ?? [];

    const previousSnapshot = existingSnapshots.find(
      item => item.date === date
    );

    const snapshot: Snapshot = {
      date,
      countries: previousSnapshot
        ? { ...previousSnapshot.countries }
        : {}
    };

    // Collect the Global chart first.
    console.log("[GLOBAL] Global Spotify chart...");

    try {
      const globalTracks = extractTracks(
        globalChart,
        artistTrackIds
      );

      snapshot.countries["GLOBAL"] = {
        country: "Global",
        code: "GLOBAL",
        status: "success",
        tracks: globalTracks
      };

      console.log(
        `  Success — ${globalTracks.length} ADÉLA track(s) found.`
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : String(error);

      saveDebugResponse("GLOBAL", globalChart);

      const previousGlobal =
        snapshot.countries["GLOBAL"];

      if (previousGlobal?.status === "success") {
        console.log(
          `  Failed — ${message}. Keeping previous successful data.`
        );
      } else {
        snapshot.countries["GLOBAL"] = {
          country: "Global",
          code: "GLOBAL",
          status: "failed",
          tracks: [],
          error: message
        };

        console.log(`  Failed — ${message}`);
      }
    }

    let successful = 0;
    let unavailable = 0;
    let failed = 0;

    for (let index = 0; index < countries.length; index++) {
      const country = countries[index];

      console.log(
        `[${index + 1}/${countries.length}] ${country.readableName} (${country.code})...`
      );

      try {
        const chart = await captureChartWithRetries(
          page,
          country.code
        );

        const entries = getChartEntries(chart);

        if (!entries) {
          saveDebugResponse(country.code, chart);

          throw new Error(
            "Spotify returned HTTP 200, but chart entries were missing."
          );
        }

        const tracks = extractTracks(
          chart,
          artistTrackIds
        );

        snapshot.countries[country.code] = {
          country: country.readableName,
          code: country.code,
          status: "success",
          tracks
        };

        successful++;

        console.log(
          `  Success — ${tracks.length} ADÉLA track(s) found.`
        );
      } catch (error) {
        const message =
          error instanceof Error
            ? error.message
            : String(error);

        const isUnavailable =
          error instanceof SpotifyResponseError &&
          error.status === 404;

        const previousCountry =
          snapshot.countries[country.code];

        if (previousCountry?.status === "success") {
          console.log(
            `  Failed — ${message}. Keeping previous successful data.`
          );

          successful++;
        } else {
          snapshot.countries[country.code] = {
            country: country.readableName,
            code: country.code,
            status: isUnavailable ? "unavailable" : "failed",
            tracks: [],
            error: message
          };

          if (isUnavailable) {
            unavailable++;
            console.log(`  Unavailable — ${message}`);
          } else {
            failed++;
            console.log(`  Failed — ${message}`);
          }
        }
      }

      if (index < countries.length - 1) {
        await sleep(COUNTRY_DELAY_MS);
      }
    }

    // Global is always the first item in the available chart list.
    const countriesAvailable: CountryFilter[] = [
      {
        code: "GLOBAL",
        readableName: "Global"
      },
      ...countries
    ];

    const snapshots = [
      ...existingSnapshots.filter(item => item.date !== date),
      snapshot
    ].sort((a, b) => a.date.localeCompare(b.date));

    const output: CoverageData = {
      artistId: ARTIST_ID,
      updatedAt: new Date().toISOString(),
      countriesAvailable,
      snapshots
    };

    saveJson(OUTPUT_FILE, output);
    saveJson(WEBSITE_OUTPUT, output);

    console.log("");
    console.log("Chart collection finished.");
    console.log("Global chart collected.");
    console.log(`Successful countries: ${successful}`);
    console.log(`Unavailable countries: ${unavailable}`);
    console.log(`Failed countries: ${failed}`);
    console.log(`Date: ${date}`);
    console.log(`Snapshots saved: ${snapshots.length}`);
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error("Chart collection failed:", error);
  process.exitCode = 1;
});
