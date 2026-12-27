import fs from 'node:fs';
import path from 'node:path';

interface PlaylistTrack {
  id: string;
  name: string;
  playcount: number;
}

interface PlaylistData {
  tracks: PlaylistTrack[];
  updatedAt: string;
}

interface HistoricalDay {
  date: string;
  streams: number | null;
  changePercent?: number | null;
}

interface HistoricalTrack {
  trackId: string;
  trackName: string;
  dailyStreams: HistoricalDay[];
  allTimePeak?: number;
}

interface HistoricalData {
  source: string;
  dailyStreamsYear: number;
  dateRange: { start: string; end: string };
  trackCount: number;
  daysPerTrack: number;
  tracks: HistoricalTrack[];
  updatedAt?: string;
}

interface BiggestTrack {
  trackName: string;
  streams: number;
  date?: string | null;
}

interface BiggestData {
  updatedAt: string;
  tracks: Record<string, BiggestTrack>;
}

interface BaselineState {
  localDate: string;
  baselinePlaycounts: Record<string, number>;
  lastCollectedPlaycounts: Record<string, number>;
}

const ROOT = process.cwd();
const PLAYLIST_FILE = path.join(ROOT, 'data/playlist.json');
const PREVIOUS_FILE = path.join(ROOT, 'data/previous-playlist.json');
const HISTORY_FILE = path.join(ROOT, 'website/public/data/historical.json');
const BIGGEST_FILE = path.join(ROOT, 'website/public/data/biggest.json');
const STATE_FILE = path.join(ROOT, 'data/daily-baseline.json');

function readJson<T>(file: string): T {
  const content = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');

  return JSON.parse(content) as T;
}

function writeJson(file: string, data: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
}

function argentinaDate(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());

  const get = (type: string) =>
    parts.find(part => part.type === type)?.value ?? '';

  return `${get('year')}-${get('month')}-${get('day')}`;
}

function previousDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);

  return new Date(Date.UTC(year, month - 1, day - 1))
    .toISOString()
    .slice(0, 10);
}

function playcountMap(data: PlaylistData): Record<string, number> {
  const result: Record<string, number> = {};

  for (const track of data.tracks) {
    if (track.id && Number.isFinite(track.playcount)) {
      result[track.id] = track.playcount;
    }
  }

  return result;
}

function updatePercentages(track: HistoricalTrack): void {
  const days = new Map(
    track.dailyStreams.map(day => [day.date, day])
  );

  for (const day of track.dailyStreams) {
    if (typeof day.streams !== 'number') {
      day.changePercent = null;
      continue;
    }

    const yesterday = days.get(previousDate(day.date));

    if (
      !yesterday ||
      typeof yesterday.streams !== 'number' ||
      yesterday.streams <= 0
    ) {
      day.changePercent = null;
      continue;
    }

    day.changePercent =
      ((day.streams - yesterday.streams) / yesterday.streams) * 100;
  }
}

async function main(): Promise<void> {
  console.log('Updating daily streaming history...');

  const currentPlaylist = readJson<PlaylistData>(PLAYLIST_FILE);
  const previousPlaylist = readJson<PlaylistData>(PREVIOUS_FILE);

  // The date the workflow is actually running.
  const collectionDate = argentinaDate();

  // Spotify's newly updated daily figures represent the previous day.
  const statsDate = previousDate(collectionDate);

  const currentCounts = playcountMap(currentPlaylist);

  let state: BaselineState;

  if (fs.existsSync(STATE_FILE)) {
    const savedState = readJson<BaselineState>(STATE_FILE);

    if (savedState.localDate === collectionDate) {
      // Same collection day: retain the original baseline.
      state = savedState;
    } else {
      // New collection day: compare against the last collection.
      state = {
        localDate: collectionDate,
        baselinePlaycounts: savedState.lastCollectedPlaycounts,
        lastCollectedPlaycounts: savedState.lastCollectedPlaycounts
      };
    }
  } else {
    state = {
      localDate: collectionDate,
      baselinePlaycounts: playcountMap(previousPlaylist),
      lastCollectedPlaycounts: playcountMap(previousPlaylist)
    };
  }

  const historical = readJson<HistoricalData>(HISTORY_FILE);
  const biggest = readJson<BiggestData>(BIGGEST_FILE);

  const historyTracks = new Map(
    historical.tracks.map(track => [track.trackId, track])
  );

  for (const currentTrack of currentPlaylist.tracks) {
    const id = currentTrack.id;
    const currentTotal = currentCounts[id];

    if (typeof currentTotal !== 'number') continue;

    const baseline = state.baselinePlaycounts[id];

    if (typeof baseline !== 'number') {
      console.log(`No baseline for ${currentTrack.name}; skipping.`);
      continue;
    }

    const dailyStreams = currentTotal - baseline;

    if (dailyStreams < 0) {
      console.log(`Negative change for ${currentTrack.name}; skipping.`);
      continue;
    }

    let historyTrack = historyTracks.get(id);

    if (!historyTrack) {
      historyTrack = {
        trackId: id,
        trackName: currentTrack.name,
        dailyStreams: []
      };

      historical.tracks.push(historyTrack);
      historyTracks.set(id, historyTrack);
    }

    historyTrack.trackName = currentTrack.name;

    const existingDay = historyTrack.dailyStreams.find(
      day => day.date === statsDate
    );

    // An unchanged cumulative playcount can mean this workflow is being
    // repeated with the same snapshot. Do not turn an unknown day into 0,
    // or overwrite a known spreadsheet value with a false zero.
    if (dailyStreams === 0) {
      console.log(
        `No new difference for ${currentTrack.name}; keeping existing ${statsDate} data.`
      );
      continue;
    }

    const newEntry: HistoricalDay = {
      date: statsDate,
      streams: dailyStreams
    };

    if (existingDay) {
      Object.assign(existingDay, newEntry);
    } else {
      historyTrack.dailyStreams.push(newEntry);
    }

    historyTrack.dailyStreams.sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    const savedPeak = biggest.tracks[id];

    if (!savedPeak || dailyStreams > savedPeak.streams) {
      biggest.tracks[id] = {
        trackName: currentTrack.name,
        streams: dailyStreams,
        date: statsDate
      };

      console.log(
        `NEW DAILY PEAK: ${currentTrack.name} — ${dailyStreams.toLocaleString('en-US')}`
      );
    }

    historyTrack.allTimePeak = Math.max(
      historyTrack.allTimePeak ?? 0,
      biggest.tracks[id].streams
    );
  }

  // Recalculate day-over-day percentages wherever consecutive
  // days both have valid stream counts.
  for (const track of historical.tracks) {
    updatePercentages(track);
  }

  historical.updatedAt = new Date().toISOString();
  historical.trackCount = historical.tracks.length;
  biggest.updatedAt = new Date().toISOString();

  // Keep the latest collection totals for the next collection day.
  state.lastCollectedPlaycounts = currentCounts;

  writeJson(HISTORY_FILE, historical);
  writeJson(BIGGEST_FILE, biggest);
  writeJson(STATE_FILE, state);

  console.log(`Collection date: ${collectionDate}`);
  console.log(`Statistics date: ${statsDate}`);
  console.log('Daily history and percentage changes updated successfully.');
}

main().catch(error => {
  console.error('DAILY HISTORY UPDATE FAILED:');
  console.error(error);
  process.exitCode = 1;
});
