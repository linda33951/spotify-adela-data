import { google } from "googleapis";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

// ==================================================
// SPOTIFY
// ==================================================

const PLAYLIST_ID = "4MpCMsJ58kMvTo4vP1e3yi";

const UPLOAD_DIR = path.join(process.cwd(), "upload");

// ==================================================
// GOOGLE SHEETS
// ==================================================

const SPREADSHEET_ID =
  "1C2crLDqMh5cr1cY0H9l03m1G5zcG-T6nHxUi7eiGZsE";

const SHEET_NAME =
  "Script";

const RANKING_SHEET_NAME =
  "Ranking";

const DAILY_SHEET_NAME =
  "Dailyy";

const BIGGEST_SHEET_NAME =
  "Biggest";

// ==================================================
// GOOGLE AUTHENTICATION
// ==================================================

const credentials = JSON.parse(
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON
);

const auth = new google.auth.GoogleAuth({
  credentials,
  scopes: [
    "https://www.googleapis.com/auth/spreadsheets"
  ]
});

// ==================================================
// READ SPOTIFY PLAYLIST FROM HAR
// ==================================================

async function getPlaylistFromHar() {

  console.log(
    "\nReading Spotify playlist data from HAR..."
  );

  const files = (await readdir(UPLOAD_DIR))
    .filter(file => file.endsWith(".har"))
    .sort();

  if (files.length === 0) {

    throw new Error(
      'No HAR file found in the "upload" folder. Run scripts/update_data.ts first.'
    );

  }

  const latestFile =
    files[files.length - 1];

  console.log(
    `Using HAR file: ${latestFile}`
  );

  const raw = await readFile(
    path.join(UPLOAD_DIR, latestFile),
    "utf8"
  );

  const har = JSON.parse(raw);

  if (!Array.isArray(har.log?.entries)) {

    throw new Error(
      "Invalid HAR file: missing log.entries."
    );

  }

  const allTracks = [];

  const seenUids = new Set();

  let totalCount = null;

  let playlistResponses = 0;

  // ------------------------------------------------
  // READ EVERY PLAYLIST RESPONSE IN THE HAR
  // ------------------------------------------------

  for (const entry of har.log.entries) {

    const content =
      entry.response?.content;

    if (!content?.text) continue;

    let responseText =
      content.text;

    // Decode base64 HAR response bodies when necessary.

    if (content.encoding === "base64") {

      responseText = Buffer
        .from(responseText, "base64")
        .toString("utf8");

    }

    let response;

    try {

      response = JSON.parse(responseText);

    }
    catch {

      continue;

    }

    const playlistContent =
      response.data?.playlistV2?.content;

    if (!Array.isArray(playlistContent?.items)) {

      continue;

    }

    playlistResponses++;

    if (playlistContent.totalCount != null) {

      totalCount = Number(
        playlistContent.totalCount
      );

    }

    // ------------------------------------------------
    // ADD TRACKS WITHOUT DUPLICATING PLAYLIST ENTRIES
    // ------------------------------------------------

    for (const item of playlistContent.items) {

      if (!item?.itemV2?.data) continue;

      /*
        Use the playlist-entry UID for deduplication.

        Do NOT deduplicate by Spotify track URI:
        the same track can legitimately appear more
        than once in a playlist.
      */

      const uid = item.uid;

      if (uid && seenUids.has(uid)) {

        continue;

      }

      if (uid) {

        seenUids.add(uid);

      }

      allTracks.push(item);

    }

  }

  // ------------------------------------------------
  // CHECK COLLECTED TRACK COUNT
  // ------------------------------------------------

  console.log(
    `Playlist responses found: ${playlistResponses}`
  );

  console.log(
    `Expected tracks: ${totalCount}`
  );

  console.log(
    `Collected playlist entries: ${allTracks.length}`
  );

  if (
    totalCount === null ||
    allTracks.length !== totalCount
  ) {

    throw new Error(
      `Incomplete playlist data. Expected ${totalCount} tracks, but collected ${allTracks.length}. Google Sheets were NOT updated. Run scripts/update_data.ts again.`
    );

  }

  // ------------------------------------------------
  // CHECK REQUIRED TRACK DATA
  // ------------------------------------------------

  const missingData = allTracks.filter(item => {

    const track = item.itemV2.data;

    return (
      !track.name ||
      track.playcount == null
    );

  });

  if (missingData.length > 0) {

    throw new Error(
      `${missingData.length} tracks are missing a name or playcount. Google Sheets were NOT updated.`
    );

  }

  console.log(
    "✓ All playlist tracks successfully collected."
  );

  return allTracks;

}

// ==================================================
// GET PREVIOUS DATA FROM GOOGLE SHEET
// ==================================================

async function getPreviousData() {

  console.log(
    "Reading previous data from Google Sheet..."
  );

  const sheets = google.sheets({

    version: "v4",

    auth

  });

  const response =
    await sheets.spreadsheets.values.get({

      spreadsheetId:
        SPREADSHEET_ID,

      range:
        `${SHEET_NAME}!A:G`

    });

  const values =
    response.data.values || [];

  const previousData =
    new Map();

  // Skip header row

  for (
    let i = 1;
    i < values.length;
    i++
  ) {

    const row =
      values[i];

    const song =
      row[1];

    const streams =
      Number(
        String(row[3] || "")
          .replace(/,/g, "")
      );

    const milestone =
      row[6] || "";

    if (!song) continue;

    previousData.set(
      song,
      {

        streams:
          Number.isFinite(streams)
            ? streams
            : 0,

        milestone

      }
    );

  }

  console.log(
    `Found previous data for ${previousData.size} songs.`
  );

  return previousData;

}

// ==================================================
// CALCULATE MILESTONE
// ==================================================

function getMilestone(streams) {

  if (
    !Number.isFinite(streams) ||
    streams < 1000000
  ) {

    return "";

  }

  // Billions

  if (streams >= 1000000000) {

    const billions =
      Math.floor(
        streams / 1000000000
      );

    return `${billions}B`;

  }

  // Millions

  const millions =
    Math.floor(
      streams / 1000000
    );

  return `${millions}M`;

}

// ==================================================
// FIND NEWLY CROSSED MILESTONE
// ==================================================

function getNewMilestone(
  previousStreams,
  currentStreams
) {

  if (
    !Number.isFinite(currentStreams)
  ) {

    return "";

  }

  if (
    !Number.isFinite(previousStreams)
  ) {

    previousStreams = 0;

  }

  const currentMilestone =
    getMilestone(
      currentStreams
    );

  if (!currentMilestone) {

    return "";

  }

  const previousMilestone =
    getMilestone(
      previousStreams
    );

  if (
    currentMilestone ===
    previousMilestone
  ) {

    return "";

  }

  return currentMilestone;

}

// ==================================================
// UPDATE EXISTING "SCRIPT" PAGE
// ==================================================

async function updateGoogleSheet(
  allTracks,
  previousData
) {

  console.log(
    "\nUpdating Google Sheet..."
  );

  const sheets = google.sheets({

    version: "v4",

    auth

  });

  const rows = [

    [
      "#",
      "Song",
      "Artist",
      "Streams",
      "Daily Change",
      "% Change",
      "Milestone"
    ]

  ];

  let position = 1;

  for (
    const item of allTracks
  ) {

    const track =
      item.itemV2?.data;

    if (!track) continue;

    const song =
      track.name || "";

    const artists =
      track.artists
        ?.items
        ?.map(
          artist =>
            artist.profile?.name
        )
        .filter(Boolean)
        .join(", ")
        || "";

    const currentStreams =
      Number(
        track.playcount
      ) || 0;

    const previous =
      previousData.get(
        song
      );

    const previousStreams =
      previous
        ?.streams || 0;

    const oldMilestone =
      previous
        ?.milestone || "";

    const newMilestone =
      getNewMilestone(
        previousStreams,
        currentStreams
      );

    const milestone =
      newMilestone ||
      oldMilestone;

    rows.push([

      position,

      song,

      artists,

      currentStreams,

      "",

      "",

      newMilestone
        ? `🎉 ${newMilestone}`
        : milestone

    ]);

    position++;

  }

  await sheets.spreadsheets.values.clear({

    spreadsheetId:
      SPREADSHEET_ID,

    range:
      `${SHEET_NAME}!A:G`

  });

  await sheets.spreadsheets.values.update({

    spreadsheetId:
      SPREADSHEET_ID,

    range:
      `${SHEET_NAME}!A1`,

    valueInputOption:
      "RAW",

    requestBody: {

      values:
        rows

    }

  });

  console.log(
    `✓ Script page updated with ${rows.length - 1} tracks.`
  );

}

// ==================================================
// GET PREVIOUS RANKING DATA
// ==================================================

async function getPreviousRanking() {

  console.log(
    "Reading previous Ranking data..."
  );

  const sheets = google.sheets({

    version: "v4",

    auth

  });

  const spreadsheet =
    await sheets.spreadsheets.get({

      spreadsheetId:
        SPREADSHEET_ID,

      fields:
        "sheets.properties"

    });

  const rankingSheet =
    spreadsheet.data.sheets?.find(
      sheet =>
        sheet.properties?.title ===
        RANKING_SHEET_NAME
    );

  if (!rankingSheet) {

    console.log(
      "Ranking page does not exist yet. It will be created."
    );

    return new Map();

  }

  const response =
    await sheets.spreadsheets.values.get({

      spreadsheetId:
        SPREADSHEET_ID,

      range:
        `${RANKING_SHEET_NAME}!A:E`

    });

  const values =
    response.data.values || [];

  const previousRanking =
    new Map();

  for (
    let i = 1;
    i < values.length;
    i++
  ) {

    const row =
      values[i];

    const rank =
      Number(row[0]);

    const song =
      row[2];

    const total =
      Number(
        String(row[3] || "")
          .replace(/,/g, "")
      );

    if (
      !song ||
      !Number.isFinite(rank)
    ) {

      continue;

    }

    previousRanking.set(
      song,
      {

        rank,

        total:
          Number.isFinite(total)
            ? total
            : 0

      }
    );

  }

  console.log(
    `Found previous ranking for ${previousRanking.size} songs.`
  );

  return previousRanking;

}

// ==================================================
// CREATE RANKING PAGE IF NEEDED
// ==================================================

async function ensureRankingSheet() {

  const sheets = google.sheets({

    version: "v4",

    auth

  });

  const spreadsheet =
    await sheets.spreadsheets.get({

      spreadsheetId:
        SPREADSHEET_ID,

      fields:
        "sheets.properties"

    });

  const exists =
    spreadsheet.data.sheets?.some(
      sheet =>
        sheet.properties?.title ===
        RANKING_SHEET_NAME
    );

  if (exists) {

    return;

  }

  console.log(
    `Creating "${RANKING_SHEET_NAME}" page...`
  );

  await sheets.spreadsheets.batchUpdate({

    spreadsheetId:
      SPREADSHEET_ID,

    requestBody: {

      requests: [

        {

          addSheet: {

            properties: {

              title:
                RANKING_SHEET_NAME

            }

          }

        }

      ]

    }

  });

  console.log(
    `✓ "${RANKING_SHEET_NAME}" page created.`
  );

}

// ==================================================
// CLEAN DUPLICATE COMBINED STREAMS
// ==================================================

function removeCombinedStreamDuplicates(
  songs,
  previousRanking
) {

  const groups =
    new Map();

  // Group songs by current Total

  for (
    const song of songs
  ) {

    if (!groups.has(song.total)) {

      groups.set(
        song.total,
        []
      );

    }

    groups
      .get(song.total)
      .push(song);

  }

  const cleanedSongs = [];

  // Process each Total group

  for (
    const [total, group]
    of groups
  ) {

    if (group.length === 1) {

      cleanedSongs.push(
        group[0]
      );

      continue;

    }

    const withPrevious =
      group.map(
        song => {

          const previous =
            previousRanking.get(
              song.song
            );

          return {

            song:
              song.song,

            total:
              song.total,

            previousTotal:
              previous?.total || 0

          };

        }
      );

    withPrevious.sort(
      (a, b) => {

        return (
          b.previousTotal -
          a.previousTotal
        );

      }
    );

    const keeper =
      withPrevious[0];

    cleanedSongs.push({

      song:
        keeper.song,

      total:
        keeper.total

    });

    for (
      let i = 1;
      i < withPrevious.length;
      i++
    ) {

      console.log(
        `Ranking: removed duplicate combined version "${withPrevious[i].song}" (${total} streams); kept "${keeper.song}".`
      );

    }

  }

  return cleanedSongs;

}

// ==================================================
// UPDATE "RANKING" PAGE
// ==================================================

async function updateRanking(
  allTracks,
  previousRanking
) {

  console.log(
    "\nUpdating Ranking page..."
  );

  const sheets = google.sheets({

    version: "v4",

    auth

  });

  await ensureRankingSheet();

  const songs = [];

  for (
    const item of allTracks
  ) {

    const track =
      item.itemV2?.data;

    if (!track) continue;

    const song =
      track.name || "";

    const total =
      Number(
        track.playcount
      ) || 0;

    songs.push({

      song,

      total

    });

  }

  const cleanedSongs =
    removeCombinedStreamDuplicates(
      songs,
      previousRanking
    );

  console.log(
    `✓ Ranking duplicate cleanup: ${songs.length - cleanedSongs.length} duplicate entries removed.`
  );

  cleanedSongs.sort(
    (a, b) => {

      return (
        b.total -
        a.total
      );

    }
  );

  const rows = [

    [
      "Rank",
      "↑/↓",
      "Song",
      "Total",
      "Previous Day"
    ]

  ];

  let rank = 1;

  for (
    const song
    of cleanedSongs
  ) {

    const previous =
      previousRanking.get(
        song.song
      );

    let movement =
      "NEW";

    let previousTotal =
      "";

    if (previous) {

      previousTotal =
        previous.total;

      if (
        rank <
        previous.rank
      ) {

        movement =
          "↑";

      }
      else if (
        rank >
        previous.rank
      ) {

        movement =
          "↓";

      }
      else {

        movement =
          "—";

      }

    }

    rows.push([

      rank,

      movement,

      song.song,

      song.total,

      previousTotal

    ]);

    rank++;

  }

  await sheets.spreadsheets.values.clear({

    spreadsheetId:
      SPREADSHEET_ID,

    range:
      `${RANKING_SHEET_NAME}!A:E`

  });

  await sheets.spreadsheets.values.update({

    spreadsheetId:
      SPREADSHEET_ID,

    range:
      `${RANKING_SHEET_NAME}!A1`,

    valueInputOption:
      "RAW",

    requestBody: {

      values:
        rows

    }

  });

  try {

    const spreadsheet =
      await sheets.spreadsheets.get({

        spreadsheetId:
          SPREADSHEET_ID,

        fields:
          "sheets.properties"

      });

    const rankingSheet =
      spreadsheet.data.sheets?.find(
        sheet =>
          sheet.properties?.title ===
          RANKING_SHEET_NAME
      );

    if (rankingSheet) {

      const sheetId =
        rankingSheet.properties.sheetId;

      await sheets.spreadsheets.batchUpdate({

        spreadsheetId:
          SPREADSHEET_ID,

        requestBody: {

          requests: [

            {

              repeatCell: {

                range: {

                  sheetId,

                  startRowIndex: 0,

                  endRowIndex: 1,

                  startColumnIndex: 0,

                  endColumnIndex: 5

                },

                cell: {

                  userEnteredFormat: {

                    textFormat: {

                      bold: true

                    }

                  }

                },

                fields:
                  "userEnteredFormat.textFormat.bold"

              }

            },

            {

              autoResizeDimensions: {

                dimensions: {

                  sheetId,

                  dimension: "COLUMNS",

                  startIndex: 0,

                  endIndex: 5

                }

              }

            }

          ]

        }

      });

    }

  }
  catch (formatError) {

    console.log(
      "Note: Ranking formatting could not be applied, but the data was updated successfully."
    );

  }

  console.log(
    `✓ Ranking page updated with ${rows.length - 1} tracks.`
  );

}

// ==================================================
// GET PREVIOUS DAILY DATA
// ==================================================

async function getPreviousDaily() {

  console.log(
    "Reading previous Daily data..."
  );

  const sheets = google.sheets({

    version: "v4",

    auth

  });

  const spreadsheet =
    await sheets.spreadsheets.get({

      spreadsheetId:
        SPREADSHEET_ID,

      fields:
        "sheets.properties"

    });

  const dailySheet =
    spreadsheet.data.sheets?.find(
      sheet =>
        sheet.properties?.title ===
        DAILY_SHEET_NAME
    );

  if (!dailySheet) {

    console.log(
      "Daily page does not exist yet. It will be created."
    );

    return {

      data:
        new Map(),

      legacy:
        new Map()

    };

  }

  const response =
    await sheets.spreadsheets.values.get({

      spreadsheetId:
        SPREADSHEET_ID,

      range:
        `${DAILY_SHEET_NAME}!A:I`

    });

  const values =
    response.data.values || [];

  /*
    ID-based Daily data.

    Key:
    ID:spotify_track_id
  */

  const previousDaily =
    new Map();

  /*
    Old Daily rows without IDs.

    Key:
    Song name

    Value:
    Array of rows
  */

  const legacyDaily =
    new Map();

  for (
    let i = 1;
    i < values.length;
    i++
  ) {

    const row =
      values[i];

    const rank =
      Number(row[0]);

    const song =
      row[2];

    const total =
      Number(
        String(row[3] || "")
          .replace(/,/g, "")
      );

    const dailyStreams =
      Number(
        String(row[4] || "")
          .replace(/,/g, "")
          .replace("+", "")
      );

    const trackId =
      row[7] || "";

    if (
      !song ||
      !Number.isFinite(rank)
    ) {

      continue;

    }

    const data = {

      rank,

      total:
        Number.isFinite(total)
          ? total
          : 0,

      dailyStreams:
        Number.isFinite(dailyStreams)
          ? dailyStreams
          : 0

    };

    if (trackId) {

      previousDaily.set(
        `ID:${trackId}`,
        data
      );

    }
    else {

      if (!legacyDaily.has(song)) {

        legacyDaily.set(
          song,
          []
        );

      }

      legacyDaily
        .get(song)
        .push(data);

    }

  }

  console.log(
    `Found ${previousDaily.size} ID-based Daily entries.`
  );

  console.log(
    `Found ${legacyDaily.size} legacy song-name entries.`
  );

  return {

    data:
      previousDaily,

    legacy:
      legacyDaily

  };

}

// ==================================================
// READ ALL-TIME RECORDS FROM "BIGGEST" PAGE
// ==================================================

async function getBiggestRecords() {
  console.log("Reading all-time daily records from Biggest...");

  const sheets = google.sheets({
    version: "v4",
    auth
  });

  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${BIGGEST_SHEET_NAME}!A:C`
  });

  const values = response.data.values || [];
  const biggestRecords = new Map();

  for (const row of values) {
    const song = String(row[0] || "").trim();

    const rawRecord = String(row[1] || "")
      .replace(/,/g, "")
      .replace(/\s/g, "");

    const record = Number(rawRecord);
    const trackId = String(row[2] || "").trim();

    if (!song || !rawRecord || !Number.isFinite(record)) {
      continue;
    }

    const data = { song, record, trackId };

    // Prefer the exact Spotify track ID.
    if (trackId) {
      biggestRecords.set(`ID:${trackId}`, data);
    }

    // Keep a name-based fallback for rows without IDs.
    const nameKey = `NAME:${song.toLowerCase()}`;

    if (!biggestRecords.has(nameKey)) {
      biggestRecords.set(nameKey, data);
    }
  }

  console.log(
    `Found ${biggestRecords.size} all-time daily record entries.`
  );

  return biggestRecords;
}

// ==================================================
// CHECK A SONG'S ALL-TIME DAILY RECORD
// ==================================================

function getRecordStatus(
  song,
  trackId,
  dailyStreams,
  biggestRecords
) {
  const id = String(trackId || "").trim();

  const recordData =
    (id && biggestRecords.get(`ID:${id}`)) ||
    biggestRecords.get(`NAME:${String(song || "").trim().toLowerCase()}`);

  if (!recordData) {
    return "No record found";
  }

  const record = recordData.record;

  if (dailyStreams > record) {
    return "🆕 NEW RECORD";
  }

  if (dailyStreams === record) {
    return "🏆 MATCHED RECORD";
  }

  return "Below record";
}

// ==================================================
// CREATE DAILY PAGE IF NEEDED
// ==================================================

async function ensureDailySheet() {

  const sheets = google.sheets({

    version: "v4",

    auth

  });

  const spreadsheet =
    await sheets.spreadsheets.get({

      spreadsheetId:
        SPREADSHEET_ID,

      fields:
        "sheets.properties"

    });

  const exists =
    spreadsheet.data.sheets?.some(
      sheet =>
        sheet.properties?.title ===
        DAILY_SHEET_NAME
    );

  if (exists) {

    return;

  }

  console.log(
    `Creating "${DAILY_SHEET_NAME}" page...`
  );

  await sheets.spreadsheets.batchUpdate({

    spreadsheetId:
      SPREADSHEET_ID,

    requestBody: {

      requests: [

        {

          addSheet: {

            properties: {

              title:
                DAILY_SHEET_NAME

            }

          }

        }

      ]

    }

  });

  console.log(
    `✓ "${DAILY_SHEET_NAME}" page created.`
  );

}

// ==================================================
// GET SPOTIFY TRACK ID
// ==================================================

function getSpotifyTrackId(track) {

  return (
    track.uri ||
    track.id ||
    ""
  );

}

// ==================================================
// FIND DUPLICATE SONG NAMES
// ==================================================

function getDuplicateSongNames(allTracks) {

  const counts =
    new Map();

  for (
    const item of allTracks
  ) {

    const track =
      item.itemV2?.data;

    if (!track) continue;

    const song =
      track.name || "";

    if (!song) continue;

    counts.set(
      song,
      (counts.get(song) || 0) + 1
    );

  }

  const duplicates =
    new Set();

  for (
    const [song, count]
    of counts
  ) {

    if (count > 1) {

      duplicates.add(song);

    }

  }

  return duplicates;

}

// ==================================================
// FIND PREVIOUS DAILY DATA FOR TRACK
// ==================================================

function findPreviousDailyData(
  song,
  trackId,
  isDuplicate,
  previousDaily
) {

  /*
    Duplicate titles:
    use Spotify Track ID.
  */

  if (
    isDuplicate &&
    trackId
  ) {

    const idKey =
      `ID:${trackId}`;

    const exact =
      previousDaily.data.get(
        idKey
      );

    if (exact) {

      return exact;

    }

    return null;

  }

  /*
    Unique titles:
    use song name.
  */

  const legacy =
    previousDaily.legacy.get(
      song
    );

  if (
    legacy &&
    legacy.length > 0
  ) {

    return legacy[0];

  }

  return null;

}

// ==================================================
// REMOVE DAILY DUPLICATES
// ==================================================

function removeDailyDuplicates(
  songs,
  previousDaily
) {

  const groups =
    new Map();

  /*
    Group by Total + Daily Streams.
  */

  for (
    const song
    of songs
  ) {

    const key =
      `${song.total}:${song.dailyStreams}`;

    if (!groups.has(key)) {

      groups.set(
        key,
        []
      );

    }

    groups
      .get(key)
      .push(song);

  }

  const cleanedSongs = [];

  for (
    const [key, group]
    of groups
  ) {

    if (group.length === 1) {

      cleanedSongs.push(
        group[0]
      );

      continue;

    }

    const withPrevious =
      group.map(
        song => {

          let previous =
            null;

          if (
            song.trackId
          ) {

            previous =
              previousDaily.data.get(
                `ID:${song.trackId}`
              );

          }

          if (!previous) {

            const legacy =
              previousDaily.legacy.get(
                song.song
              );

            if (
              legacy &&
              legacy.length > 0
            ) {

              let closest =
                legacy[0];

              let smallestDifference =
                Math.abs(
                  song.total -
                  closest.total
                );

              for (
                let i = 1;
                i < legacy.length;
                i++
              ) {

                const difference =
                  Math.abs(
                    song.total -
                    legacy[i].total
                  );

                if (
                  difference <
                  smallestDifference
                ) {

                  smallestDifference =
                    difference;

                  closest =
                    legacy[i];

                }

              }

              previous =
                closest;

            }

          }

          return {

            song,

            previous

          };

        }
      );

    withPrevious.sort(
      (a, b) => {

        const aTotal =
          a.previous?.total || 0;

        const bTotal =
          b.previous?.total || 0;

        return (
          bTotal -
          aTotal
        );

      }
    );

    const keeper =
      withPrevious[0];

    cleanedSongs.push(
      keeper.song
    );

    for (
      let i = 1;
      i < withPrevious.length;
      i++
    ) {

      const removed =
        withPrevious[i].song;

      console.log(
        `Daily: removed duplicate merged version "${removed.song}" (Total: ${removed.total}, Daily Streams: ${removed.dailyStreams}); kept "${keeper.song}".`
      );

    }

  }

  return cleanedSongs;

}

// ==================================================
// UPDATE "DAILY" PAGE
// ==================================================

async function updateDaily(
  allTracks,
  previousData,
  previousRanking,
  previousDaily,
  biggestRecords
) {

  console.log(
    "\nUpdating Daily page..."
  );

  const sheets = google.sheets({

    version: "v4",

    auth

  });

  await ensureDailySheet();

  // ------------------------------------------------
  // FIND DUPLICATE SONG NAMES
  // ------------------------------------------------

  const duplicateSongs =
    getDuplicateSongNames(
      allTracks
    );

  console.log(
    `Found ${duplicateSongs.size} duplicate song names.`
  );

  // ------------------------------------------------
  // PREPARE DAILY SONGS
  // ------------------------------------------------

  const dailySongs = [];

  const usedLegacyRows =
    new Set();

  for (
    const item of allTracks
  ) {

    const track =
      item.itemV2?.data;

    if (!track) continue;

    const song =
      track.name || "";

    const total =
      Number(
        track.playcount
      ) || 0;

    const trackId =
      getSpotifyTrackId(
        track
      );

    const isDuplicate =
      duplicateSongs.has(
        song
      );

    let previous =
      findPreviousDailyData(
        song,
        trackId,
        isDuplicate,
        previousDaily
      );

    // ------------------------------------------------
    // LEGACY MATCH FOR DUPLICATE TITLES
    // ------------------------------------------------

    if (
      isDuplicate &&
      !previous
    ) {

      const legacyRows =
        previousDaily.legacy.get(
          song
        ) || [];

      let closest =
        null;

      let closestIndex =
        -1;

      let smallestDifference =
        Infinity;

      for (
        let i = 0;
        i < legacyRows.length;
        i++
      ) {

        const candidate =
          legacyRows[i];

        if (
          usedLegacyRows.has(
            `${song}:${i}`
          )
        ) {

          continue;

        }

        const difference =
          Math.abs(
            total -
            candidate.total
          );

        if (
          difference <
          smallestDifference
        ) {

          smallestDifference =
            difference;

          closest =
            candidate;

          closestIndex =
            i;

        }

      }

      if (
        closest &&
        closestIndex !== -1
      ) {

        previous =
          closest;

        usedLegacyRows.add(
          `${song}:${closestIndex}`
        );

      }

    }

    const previousTotal =
      previous?.total || 0;

    /*
      Today's Daily Streams:
      Current Total - Previous Total
    */

    const dailyStreams =
      previousTotal > 0
        ? total - previousTotal
        : 0;

    dailySongs.push({

      song,

      total,

      dailyStreams,

      trackId,

      isDuplicate,

      previous

    });

  }

  // ------------------------------------------------
  // REMOVE DAILY MERGED DUPLICATES
  // ------------------------------------------------

  const cleanedDailySongs =
    removeDailyDuplicates(
      dailySongs,
      previousDaily
    );

  console.log(
    `✓ Daily duplicate cleanup: ${dailySongs.length - cleanedDailySongs.length} duplicate entries removed.`
  );

  // ------------------------------------------------
  // SORT BY DAILY STREAMS
  // ------------------------------------------------

  cleanedDailySongs.sort(
    (a, b) => {

      return (
        b.dailyStreams -
        a.dailyStreams
      );

    }
  );

  // ------------------------------------------------
  // CREATE DAILY ROWS
  // ------------------------------------------------

  const rows = [

    [
      "Rank",
      "↑/↓",
      "Song",
      "Total",
      "Daily Streams",
      "Daily Change",
      "% Change",
      "Track ID",
      "Record Status"
    ]

  ];

  let rank = 1;

  for (
    const song
    of cleanedDailySongs
  ) {

    let previous =
      null;

    if (
      song.isDuplicate &&
      song.trackId
    ) {

      previous =
        previousDaily.data.get(
          `ID:${song.trackId}`
        );

    }
    else {

      const legacy =
        previousDaily.legacy.get(
          song.song
        );

      if (
        legacy &&
        legacy.length > 0
      ) {

        previous =
          legacy[0];

      }

    }

    if (
      !previous &&
      song.previous
    ) {

      previous =
        song.previous;

    }

    let movement =
      "NEW";

    let dailyChange =
      "";

    let percentChange =
      "";

    if (previous) {

      // RANK MOVEMENT

      const positionChange =
        previous.rank - rank;

      if (
        positionChange > 0
      ) {

        movement =
          `+${positionChange}`;

      }
      else if (
        positionChange < 0
      ) {

        movement =
          `${positionChange}`;

      }
      else {

        movement =
          "=";

      }

      // DAILY CHANGE

      dailyChange =
        song.dailyStreams -
        previous.dailyStreams;

      // PERCENTAGE CHANGE

      if (
        previous.dailyStreams !== 0
      ) {

        percentChange =
          (
            dailyChange /
            previous.dailyStreams
          ) * 100;

      }

    }

    /*
      Only duplicate song names receive a
      Track ID in the spreadsheet.
    */

    const displayedTrackId =
      song.isDuplicate
        ? song.trackId
        : "";

    // ------------------------------------------------
    // CHECK ALL-TIME DAILY RECORD
    // ------------------------------------------------

    const recordStatus =
      getRecordStatus(
        song.song,
        song.trackId,
        song.dailyStreams,
        biggestRecords
      );

    rows.push([

      rank,

      movement,

      song.song,

      song.total,

      song.dailyStreams,

      dailyChange,

      Number.isFinite(percentChange)
        ? percentChange
        : "",

      displayedTrackId,

      recordStatus

    ]);

    rank++;

  }

  // ------------------------------------------------
  // CLEAR ONLY DAILY PAGE
  // ------------------------------------------------

  await sheets.spreadsheets.values.clear({

    spreadsheetId:
      SPREADSHEET_ID,

    range:
      `${DAILY_SHEET_NAME}!A:I`

  });

  // ------------------------------------------------
  // WRITE DAILY DATA
  // ------------------------------------------------

  await sheets.spreadsheets.values.update({

    spreadsheetId:
      SPREADSHEET_ID,

    range:
      `${DAILY_SHEET_NAME}!A3`,

    valueInputOption:
      "RAW",

    requestBody: {

      values:
        rows

    }

  });

  // ------------------------------------------------
  // FORMAT DAILY PAGE
  // ------------------------------------------------

  try {

    const spreadsheet =
      await sheets.spreadsheets.get({

        spreadsheetId:
          SPREADSHEET_ID,

        fields:
          "sheets.properties"

      });

    const dailySheet =
      spreadsheet.data.sheets?.find(
        sheet =>
          sheet.properties?.title ===
          DAILY_SHEET_NAME
      );

    if (dailySheet) {

      const sheetId =
        dailySheet.properties.sheetId;

      await sheets.spreadsheets.batchUpdate({

        spreadsheetId:
          SPREADSHEET_ID,

        requestBody: {

          requests: [

            // Bold header

            {

              repeatCell: {

                range: {

                  sheetId,

                  startRowIndex: 2,

                  endRowIndex: 3,

                  startColumnIndex: 0,

                  endColumnIndex: 9

                },

                cell: {

                  userEnteredFormat: {

                    textFormat: {

                      bold: true

                    }

                  }

                },

                fields:
                  "userEnteredFormat.textFormat.bold"

              }

            },

            // Auto resize columns

            {

              autoResizeDimensions: {

                dimensions: {

                  sheetId,

                  dimension: "COLUMNS",

                  startIndex: 0,

                  endIndex: 9

                }

              }

            },

            // Format % Change

            {

              repeatCell: {

                range: {

                  sheetId,

                  startRowIndex: 3,

                  endRowIndex: 10000,

                  startColumnIndex: 6,

                  endColumnIndex: 7

                },

                cell: {

                  userEnteredFormat: {

                    numberFormat: {

                      type: "NUMBER",

                      pattern: "0.00\"%\""

                    }

                  }

                },

                fields:
                  "userEnteredFormat.numberFormat"

              }

            }

          ]

        }

      });

    }

  }
  catch (formatError) {

    console.log(
      "Note: Daily formatting could not be applied, but the data was updated successfully."
    );

  }

  console.log(
    `✓ Daily page updated with ${rows.length - 1} tracks, including all-time record checks.`
  );

}

// ==================================================
// MAIN
// ==================================================

async function main() {

  console.log(
    "=========================================="
  );

  console.log(
    "DOROFEEVA Spotify Tracker"
  );

  console.log(
    "==========================================\n"
  );

  // ------------------------------------------------
  // READ PREVIOUS SCRIPT DATA
  // ------------------------------------------------

  const previousData =
    await getPreviousData();

  // ------------------------------------------------
  // READ PREVIOUS RANKING
  // ------------------------------------------------

  const previousRanking =
    await getPreviousRanking();

  // ------------------------------------------------
  // READ PREVIOUS DAILY
  // ------------------------------------------------

  const previousDaily =
    await getPreviousDaily();

  // ------------------------------------------------
  // READ BIGGEST ALL-TIME DAILY RECORDS
  // ------------------------------------------------

  const biggestRecords =
    await getBiggestRecords();

  // ------------------------------------------------
  // FETCH SPOTIFY PLAYLIST FROM HAR
  // ------------------------------------------------

  console.log(
    "\nFetching DOROFEEVA playlist from HAR..."
  );

  const allTracks =
    await getPlaylistFromHar();

  // ------------------------------------------------
  // RESULTS
  // ------------------------------------------------

  console.log(
    `\nCollected ${allTracks.length} tracks.\n`
  );

  console.log(
    "=========================================="
  );

  let position = 1;

  for (
    const item of allTracks
  ) {

    const track =
      item.itemV2?.data;

    if (!track) continue;

    console.log(
      `${position}. ${track.name} — ${track.playcount}`
    );

    position++;

  }

  console.log(
    "=========================================="
  );

  // ------------------------------------------------
  // UPDATE SCRIPT
  // ------------------------------------------------

  await updateGoogleSheet(
    allTracks,
    previousData
  );

  // ------------------------------------------------
  // UPDATE RANKING
  // ------------------------------------------------

  await updateRanking(
    allTracks,
    previousRanking
  );

  // ------------------------------------------------
  // UPDATE DAILY
  // ------------------------------------------------

  await updateDaily(
    allTracks,
    previousData,
    previousRanking,
    previousDaily,
    biggestRecords
  );

  // ------------------------------------------------
  // DONE
  // ------------------------------------------------

  console.log(
    "\n=========================================="
  );

  console.log(
    "✓ EVERYTHING DONE"
  );

  console.log(
    `✓ ${allTracks.length} tracks updated`
  );

  console.log(
    `✓ Sheet: ${SHEET_NAME}`
  );

  console.log(
    `✓ Ranking: ${RANKING_SHEET_NAME}`
  );

  console.log(
    `✓ Daily: ${DAILY_SHEET_NAME}`
  );

  console.log(
    `✓ All-time records checked against: ${BIGGEST_SHEET_NAME}`
  );

  console.log(
    "=========================================="
  );

}

// ==================================================
// ERROR HANDLING
// ==================================================

main().catch(error => {
  console.error("\n==========================================");
  console.error("ERROR:");
  console.error(error);
  console.error("==========================================");

  process.exitCode = 1;
});