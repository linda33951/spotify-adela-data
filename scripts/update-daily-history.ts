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
  dateRange: {
    start: string;
    end: string;
  };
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
  return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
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
  const value = new Date(Date.UTC(year, month - 1, day - 1));

  return value.toISOString().slice(0, 10);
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

async function main(): Promise<void> {
  console.log('Updating daily streaming history...');

  const currentPlaylist = readJson<PlaylistData>(PLAYLIST_FILE);
  const previousPlaylist = readJson<PlaylistData>(PREVIOUS_FILE);

  const currentDate = argentinaDate();
  const currentCounts = playcountMap(currentPlaylist);

  let state: BaselineState;

  if (fs.existsSync(STATE_FILE)) {
    const savedState = readJson<BaselineState>(STATE_FILE);

    if (savedState.localDate === currentDate) {
      // Same day: retain the original baseline.
      // This prevents repeated runs from counting streams twice.
      state = savedState;
    } else {
      // New day: yesterday's last collected totals become today's baseline.
      state = {
        localDate: currentDate,
        baselinePlaycounts: savedState.lastCollectedPlaycounts,
        lastCollectedPlaycounts: savedState.lastCollectedPlaycounts
      };
    }
  } else {
    // First run: use the playlist snapshot from before this collection.
    state = {
      localDate: currentDate,
      baselinePlaycounts: playcountMap(previousPlaylist),
      lastCollectedPlaycounts: playcountMap(previousPlaylist)
    };
  }

  const historical: HistoricalData = readJson<HistoricalData>(HISTORY_FILE);
  const biggest: BiggestData = readJson<BiggestData>(BIGGEST_FILE);

  const historyTracks = new Map(
    historical.tracks.map(track => [track.trackId, track])
  );

  for (const currentTrack of currentPlaylist.tracks) {
    const id = currentTrack.id;
    const currentTotal = currentCounts[id];

    if (typeof currentTotal !== 'number') continue;

    const baseline = state.baselinePlaycounts[id];

    if (typeof baseline !== 'number') {
      console.log(`No baseline for ${currentTrack.name}; skipping daily delta.`);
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

    const previousEntry = historyTrack.dailyStreams.find(
      day => day.date === currentDate
    );

    // Compare today's daily streams with the previous day's daily streams.
    const yesterday = previousDate(currentDate);

    const yesterdayEntry = historyTrack.dailyStreams.find(
      day => day.date === yesterday
    );

    let changePercent: number | null = null;

    if (
      yesterdayEntry &&
      typeof yesterdayEntry.streams === 'number' &&
      yesterdayEntry.streams > 0
    ) {
      changePercent =
        ((dailyStreams - yesterdayEntry.streams) /
          yesterdayEntry.streams) * 100;
    }

    const newEntry: HistoricalDay = {
      date: currentDate,
      streams: dailyStreams,
      changePercent
    };

    if (previousEntry) {
      Object.assign(previousEntry, newEntry);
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
        date: currentDate
      };

      console.log(
        `NEW DAILY PEAK: ${currentTrack.name} — ${dailyStreams.toLocaleString('en-US')}`
      );
    }

    historyTrack.allTimePeak = Math.max(
      historyTrack.allTimePeak ?? 0,
      biggest.tracks[id].streams
    );

    console.log(
      `${currentTrack.name}: ${dailyStreams.toLocaleString('en-US')} daily streams`
    );
  }

  historical.updatedAt = new Date().toISOString();
  historical.trackCount = historical.tracks.length;

  biggest.updatedAt = new Date().toISOString();

  state.lastCollectedPlaycounts = currentCounts;

  writeJson(HISTORY_FILE, historical);
  writeJson(BIGGEST_FILE, biggest);
  writeJson(STATE_FILE, state);

  console.log('Daily history updated successfully.');
}

main().catch(error => {
  console.error('DAILY HISTORY UPDATE FAILED:');
  console.error(error);
  process.exitCode = 1;
});