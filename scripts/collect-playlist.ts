import { chromium, type Request } from "playwright";
import fs from "node:fs";
import path from "node:path";

const PLAYLIST_ID = "0ETJiN8RMU2IlzagKEwgt7";
const PLAYLIST_URL = `https://open.spotify.com/playlist/${PLAYLIST_ID}`;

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

function getSpotifyUrl(uri: string, type: "track" | "album"): string {
  const id = uri.match(
    new RegExp(`spotify:${type}:([a-zA-Z0-9]+)`)
  )?.[1];

  return id ? `https://open.spotify.com/${type}/${id}` : "";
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

  if (!track) {
    return null;
  }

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

  // Select the largest available artwork image.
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

    let capturedRequest: Promise<SpotifyRequestData> | null = null;

    // Capture Spotify's authenticated playlist GraphQL request.
    page.on("request", (request: Request) => {
      if (request.method() !== "POST") {
        return;
      }

      const postData = request.postData();

      if (!postData) {
        return;
      }

      let body: Record<string, any>;

      try {
        body = JSON.parse(postData);
      } catch {
        return;
      }

      if (body.operationName !== "fetchPlaylist") {
        return;
      }

      if (capturedRequest) {
        return;
      }

      console.log(
        "Spotify playlist request detected:",
        body.operationName
      );

      capturedRequest = (async () => {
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

        return {
          url: request.url(),
          headers,
          body
        };
      })();
    });

    console.log("Opening ADÉLA playlist...");

    await page.goto(PLAYLIST_URL, {
      waitUntil: "domcontentloaded"
    });

    await page.waitForSelector(
      '[data-testid="playlist-tracklist"]',
      { timeout: 30000 }
    );

    // Give Spotify time to send its GraphQL request.
    for (let i = 0; i < 40 && !capturedRequest; i++) {
      await page.waitForTimeout(500);
    }

    if (!capturedRequest) {
      throw new Error(
        "Could not capture Spotify's playlist GraphQL request. " +
        "Check that the playlist loaded and your session is valid."
      );
    }

    const spotifyRequest = await capturedRequest;

    console.log("\nSpotify GraphQL request captured!");
    console.log("Endpoint:", spotifyRequest.url);

    if (!spotifyRequest.body.variables) {
      throw new Error(
        "The captured Spotify request has no variables object."
      );
    }

    // Fetch playlist entries using the captured authenticated request.
    async function getPlaylist(offset: number, limit: number) {
      const body = {
        ...spotifyRequest.body,
        variables: {
          ...spotifyRequest.body.variables,
          uri: `spotify:playlist:${PLAYLIST_ID}`,
          offset,
          limit
        }
      };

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
          body
        }
      );

      if (!result.ok) {
        throw new Error(
          `Spotify returned HTTP ${result.status}: ${result.text.slice(0, 1000)}`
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
          `Spotify GraphQL error: ${JSON.stringify(parsed.errors).slice(0, 2000)}`
        );
      }

      return parsed;
    }

    console.log("\nFetching playlist contents...");

    const firstResponse = await getPlaylist(0, BATCH_SIZE);

    const firstContent =
      firstResponse?.data?.playlistV2?.content;

    if (!firstContent || !Array.isArray(firstContent.items)) {
      throw new Error(
        "Spotify returned an unexpected playlist response. " +
        "The response structure may have changed."
      );
    }

    const totalCount = Number(firstContent.totalCount);

    if (!Number.isFinite(totalCount) || totalCount < 0) {
      throw new Error("Could not determine playlist track count.");
    }

    console.log(`Spotify reports ${totalCount} playlist entries.`);

    let allTracks = [...firstContent.items];

    // Fetch every remaining page automatically.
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

    // Convert Spotify's response into website-ready track data.
    const tracks = allTracks
      .map(getTrackData)
      .filter(
        (track): track is TrackData =>
          track !== null && track.id !== ""
      );

    // Keep only one entry per Spotify track ID.
    const uniqueTracks = Array.from(
      new Map(
        tracks.map(track => [track.id, track])
      ).values()
    );

    const artworkCount = uniqueTracks.filter(
      track => track.artwork
    ).length;

    console.log("\n==================================");
    console.log("COLLECTION RESULTS");
    console.log("==================================");
    console.log("Playlist entries:", allTracks.length);
    console.log("Valid tracks:", tracks.length);
    console.log("Unique track IDs:", uniqueTracks.length);
    console.log("Tracks with artwork:", artworkCount);
    console.log(
      "Duplicate entries:",
      tracks.length - uniqueTracks.length
    );

    const output = {
      playlistId: PLAYLIST_ID,
      updatedAt: new Date().toISOString(),
      totalCount,
      uniqueTrackCount: uniqueTracks.length,
      tracks: uniqueTracks
    };

    // Save the main historical/project data file.
    const outputPath = path.resolve("data/playlist.json");

    fs.mkdirSync(path.dirname(outputPath), {
      recursive: true
    });

    fs.writeFileSync(
      outputPath,
      JSON.stringify(output, null, 2),
      "utf8"
    );

    // Also save a copy that Angular can serve to the website.
    const websiteOutputPath = path.resolve(
      "website/public/data/playlist.json"
    );

    fs.mkdirSync(path.dirname(websiteOutputPath), {
      recursive: true
    });

    fs.writeFileSync(
      websiteOutputPath,
      JSON.stringify(output, null, 2),
      "utf8"
    );

    console.log("\nSaved project data:", outputPath);
    console.log("Saved website data:", websiteOutputPath);
    console.log("==================================");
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