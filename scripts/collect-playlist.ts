
import { chromium, type Request } from "playwright";
import fs from "node:fs";
import path from "node:path";

const PLAYLIST_ID = "0ETJiN8RMU2IlzagKEwgt7";
const ARTIST_ID = "2qanRMyA5bNuTvz1dK45OP";

const PLAYLIST_URL =
  `https://open.spotify.com/playlist/${PLAYLIST_ID}`;

const ARTIST_URL =
  `https://open.spotify.com/artist/${ARTIST_ID}`;

const BATCH_SIZE = 50;

type SpotifyRequestData = {
  url: string;
  headers: Record<string, string>;
  body: Record<string, any>;
};

type TrackData = {
  id: string;
  uri: string;
  url: string;
  name: string;
  artist: string;
  album: string;
  albumUri: string;
  albumUrl: string;
  artwork: string;
  playcount: number;
};

type AudienceStats = {
  followers: number;
  monthlyListeners: number;
  topCities: {
    city: string;
    country: string;
    numberOfListeners: number;
    region: string;
  }[];
  worldRank: number | null;
};

type AudienceRecord = {
  date: string;
  monthlyListeners: number;
  followers: number;
  monthlyListenersChange: number | null;
  followersChange: number | null;
};

type AudienceHistory = {
  artistId: string;
  records: AudienceRecord[];
};

function getArgentinaDate(): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const year = parts.find(p => p.type === "year")!.value;
  const month = parts.find(p => p.type === "month")!.value;
  const day = parts.find(p => p.type === "day")!.value;

  return `${year}-${month}-${day}`;
}

function readJson<T>(file: string, fallback: T): T {
  if (!fs.existsSync(file)) return fallback;

  const content = fs.readFileSync(file, "utf8")
    .replace(/^\uFEFF/, "");

  return JSON.parse(content) as T;
}

function writeJson(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), {
    recursive: true
  });

  fs.writeFileSync(
    file,
    JSON.stringify(data, null, 2),
    "utf8"
  );
}

function getSpotifyUrl(
  uri: string,
  type: "track" | "album"
): string {
  const id = uri.match(
    new RegExp(`spotify:${type}:([a-zA-Z0-9]+)`)
  )?.[1];

  return id
    ? `https://open.spotify.com/${type}/${id}`
    : "";
}

function getTrackId(track: any): string {
  const uri = track?.uri || "";

  return (
    track?.id ||
    uri.match(/spotify:track:([a-zA-Z0-9]+)/)?.[1] ||
    ""
  );
}

function getTrackData(item: any): TrackData | null {
  const track = item?.itemV2?.data;

  if (!track) return null;

  const albumData =
    track.albumOfTrack ||
    track.album ||
    {};

  const artists =
    track.artists?.items
      ?.map((artist: any) => artist.profile?.name)
      .filter(Boolean)
      .join(", ") || "";

  const artworkSources =
    albumData.coverArt?.sources || [];

  const artwork = [...artworkSources]
    .sort((a: any, b: any) =>
      (Number(b.width) * Number(b.height)) -
      (Number(a.width) * Number(a.height))
    )[0]?.url || "";

  const uri = track.uri || "";
  const albumUri = albumData.uri || "";

  return {
    id: getTrackId(track),
    uri,
    url: getSpotifyUrl(uri, "track"),
    name: track.name || "",
    artist: artists,
    album: albumData.name || "",
    albumUri,
    albumUrl: getSpotifyUrl(albumUri, "album"),
    artwork,
    playcount: Number(track.playcount) || 0
  };
}

async function getRequestData(
  request: Request
): Promise<SpotifyRequestData> {
  const originalHeaders = await request.allHeaders();
  const headers: Record<string, string> = {};

  for (const [key, value] of Object.entries(originalHeaders)) {
    const lower = key.toLowerCase();

    if (
      lower === "authorization" ||
      lower === "client-token" ||
      lower === "content-type" ||
      lower === "app-platform" ||
      lower === "spotify-app-version"
    ) {
      headers[lower] = value;
    }
  }

  if (!headers.authorization || !headers["client-token"]) {
    throw new Error(
      "Spotify authentication headers were not found."
    );
  }

  const body = JSON.parse(request.postData() || "{}");

  return {
    url: request.url(),
    headers,
    body
  };
}

async function executeSpotifyRequest(
  page: any,
  spotifyRequest: SpotifyRequestData
): Promise<any> {
  const result = await page.evaluate(
    async ({ url, headers, body }) => {
      const response = await fetch(url, {
        method: "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(body)
      });

      return {
        ok: response.ok,
        status: response.status,
        text: await response.text()
      };
    },
    {
      url: spotifyRequest.url,
      headers: spotifyRequest.headers,
      body: spotifyRequest.body
    }
  );

  if (!result.ok) {
    throw new Error(
      `Spotify returned HTTP ${result.status}: ` +
      result.text.slice(0, 1000)
    );
  }

  let parsed: any;

  try {
    parsed = JSON.parse(result.text);
  } catch {
    throw new Error(
      `Spotify returned invalid JSON: ${result.text.slice(0, 1000)}`
    );
  }

  if (parsed.errors?.length) {
    throw new Error(
      `Spotify GraphQL error: ${
        JSON.stringify(parsed.errors).slice(0, 2000)
      }`
    );
  }

  return parsed;
}

function saveAudienceData(stats: AudienceStats) {
  const date = getArgentinaDate();
  const updatedAt = new Date().toISOString();

  const audience = {
    artistId: ARTIST_ID,
    updatedAt,
    date,
    monthlyListeners: stats.monthlyListeners,
    followers: stats.followers,
    worldRank: stats.worldRank,
    topCities: stats.topCities
  };

  const historyPath = path.resolve(
    "data/audience-history.json"
  );

  const history: AudienceHistory = readJson(
    historyPath,
    {
      artistId: ARTIST_ID,
      records: []
    }
  );

  // Find the previous recorded date, excluding today's record.
  const previousRecords = history.records
    .filter(record => record.date < date)
    .sort((a, b) => b.date.localeCompare(a.date));

  const previous = previousRecords[0];

  const record: AudienceRecord = {
    date,
    monthlyListeners: stats.monthlyListeners,
    followers: stats.followers,
    monthlyListenersChange: previous
      ? stats.monthlyListeners - previous.monthlyListeners
      : null,
    followersChange: previous
      ? stats.followers - previous.followers
      : null
  };

  // Replace today's record if the workflow runs again.
  const existingIndex = history.records.findIndex(
    item => item.date === date
  );

  if (existingIndex >= 0) {
    history.records[existingIndex] = record;
  } else {
    history.records.push(record);
  }

  history.records.sort((a, b) =>
    a.date.localeCompare(b.date)
  );

  writeJson(
    path.resolve("data/audience.json"),
    audience
  );

  writeJson(
    path.resolve("website/public/data/audience.json"),
    audience
  );

  writeJson(historyPath, history);

  writeJson(
    path.resolve("website/public/data/audience-history.json"),
    history
  );

  console.log("\n==================================");
  console.log("AUDIENCE COLLECTION RESULTS");
  console.log("==================================");
  console.log("Statistics date:", date);
  console.log(
    "Monthly listeners:",
    stats.monthlyListeners.toLocaleString("en-US")
  );
  console.log(
    "Monthly listeners change:",
    record.monthlyListenersChange
  );
  console.log(
    "Followers:",
    stats.followers.toLocaleString("en-US")
  );
  console.log(
    "Followers change:",
    record.followersChange
  );
  console.log("Worldwide rank:", stats.worldRank);
  console.log("Top cities:", stats.topCities.length);
  console.log("Audience files saved.");
}

async function main() {
  console.log("==================================");
  console.log("ADÉLA SPOTIFY DATA COLLECTOR");
  console.log("==================================\n");

  const browser = await chromium.launch({
    headless: process.env.CI === "true"
  });

  try {
    const context = await browser.newContext({
      storageState: path.resolve("auth/spotify-state.json")
    });

    const page = await context.newPage();

    let playlistRequest: Promise<SpotifyRequestData> | null = null;
    let artistRequest: Promise<SpotifyRequestData> | null = null;

    // Capture both Spotify GraphQL requests.
    page.on("request", (request: Request) => {
      if (request.method() !== "POST") return;

      let body: Record<string, any>;

      try {
        body = JSON.parse(request.postData() || "{}");
      } catch {
        return;
      }

      if (
        body.operationName === "fetchPlaylist" &&
        !playlistRequest
      ) {
        console.log("Playlist request detected.");

        playlistRequest = getRequestData(request);
      }

      if (
        body.operationName === "queryArtistOverview" &&
        !artistRequest
      ) {
        console.log("Artist audience request detected.");

        artistRequest = getRequestData(request);
      }
    });

    // ==================================
    // 1. COLLECT PLAYLIST
    // ==================================

    console.log("\nOpening ADÉLA playlist...");

    await page.goto(PLAYLIST_URL, {
      waitUntil: "domcontentloaded"
    });

    await page.waitForSelector(
      '[data-testid="playlist-tracklist"]',
      { timeout: 30000 }
    );

    for (let i = 0; i < 40 && !playlistRequest; i++) {
      await page.waitForTimeout(500);
    }

    if (!playlistRequest) {
      throw new Error(
        "Could not capture Spotify's playlist request."
      );
    }

    const spotifyPlaylistRequest = await playlistRequest;

    console.log("Playlist GraphQL request captured!");

    async function getPlaylist(offset: number, limit: number) {
      const body = {
        ...spotifyPlaylistRequest.body,
        variables: {
          ...spotifyPlaylistRequest.body.variables,
          uri: `spotify:playlist:${PLAYLIST_ID}`,
          offset,
          limit
        }
      };

      return executeSpotifyRequest(page, {
        ...spotifyPlaylistRequest,
        body
      });
    }

    console.log("\nFetching playlist contents...");

    const firstResponse = await getPlaylist(0, BATCH_SIZE);

    const firstContent =
      firstResponse?.data?.playlistV2?.content;

    if (!firstContent || !Array.isArray(firstContent.items)) {
      throw new Error(
        "Spotify returned an unexpected playlist response."
      );
    }

    const totalCount = Number(firstContent.totalCount);

    if (!Number.isFinite(totalCount) || totalCount < 0) {
      throw new Error("Could not determine playlist track count.");
    }

    console.log(`Spotify reports ${totalCount} entries.`);

    let allTracks = [...firstContent.items];

    for (
      let offset = BATCH_SIZE;
      offset < totalCount;
      offset += BATCH_SIZE
    ) {
      const limit = Math.min(
        BATCH_SIZE,
        totalCount - offset
      );

      console.log(
        `Fetching entries ${offset + 1}-${offset + limit}...`
      );

      const response = await getPlaylist(offset, limit);

      const items =
        response?.data?.playlistV2?.content?.items;

      if (!Array.isArray(items)) {
        throw new Error(
          `No playlist entries returned at offset ${offset}.`
        );
      }

      allTracks.push(...items);
    }

    const tracks = allTracks
      .map(getTrackData)
      .filter(
        (track): track is TrackData =>
          track !== null && track.id !== ""
      );

    const uniqueTracks = Array.from(
      new Map(
        tracks.map(track => [track.id, track])
      ).values()
    );

    const output = {
      playlistId: PLAYLIST_ID,
      updatedAt: new Date().toISOString(),
      totalCount,
      uniqueTrackCount: uniqueTracks.length,
      tracks: uniqueTracks
    };

    writeJson(
      path.resolve("data/playlist.json"),
      output
    );

    writeJson(
      path.resolve("website/public/data/playlist.json"),
      output
    );

    console.log("\nPlaylist collection complete!");
    console.log("Unique tracks:", uniqueTracks.length);

    // ==================================
    // 2. COLLECT ARTIST AUDIENCE
    // ==================================

    console.log("\nOpening ADÉLA artist page...");

    await page.goto(ARTIST_URL, {
      waitUntil: "domcontentloaded",
      timeout: 60000
    });

    for (let i = 0; i < 60 && !artistRequest; i++) {
      await page.waitForTimeout(500);
    }

    if (!artistRequest) {
      throw new Error(
        "Could not capture Spotify's queryArtistOverview request."
      );
    }

    const spotifyArtistRequest = await artistRequest;

    console.log("Artist GraphQL request captured!");

    const artistResponse = await executeSpotifyRequest(
      page,
      spotifyArtistRequest
    );

    const stats = artistResponse?.data?.artistUnion?.stats;

    if (
      !stats ||
      typeof stats.monthlyListeners !== "number" ||
      typeof stats.followers !== "number"
    ) {
      throw new Error(
        "Spotify did not return valid monthly listeners and followers. " +
        "Response structure may have changed."
      );
    }

    const audienceStats: AudienceStats = {
      monthlyListeners: stats.monthlyListeners,
      followers: stats.followers,
      topCities: (stats.topCities?.items || []).map(
        (city: any) => ({
          city: city.city || "",
          country: city.country || "",
          numberOfListeners: Number(city.numberOfListeners) || 0,
          region: city.region || ""
        })
      ),
      worldRank:
        typeof stats.worldRank === "number"
          ? stats.worldRank
          : null
    };

    saveAudienceData(audienceStats);

    console.log("\n==================================");
    console.log("COLLECTION COMPLETE");
    console.log("==================================");

  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error("\nCOLLECTION FAILED:");
  console.error(error);
  process.exitCode = 1;
});
