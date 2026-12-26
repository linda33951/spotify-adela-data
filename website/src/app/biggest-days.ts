
import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { RouterLink } from '@angular/router';

interface DailyStream {
  date: string;
  streams: number | null;
}

interface HistoricalTrack {
  trackId: string;
  trackName: string;
  dailyStreams: DailyStream[];
  allTimePeak: number;
}

interface SongDay {
  trackId: string;
  trackName: string;
  date: string;
  streams: number;
}

interface SongPeak {
  trackId: string;
  trackName: string;
  date: string;
  streams: number;
}

interface CombinedDay {
  date: string;
  streams: number;
  recordedTracks: number;
  totalTracks: number;
  complete: boolean;
}

@Component({
  selector: 'app-biggest-days',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './biggest-days.html',
  styleUrl: './biggest-days.scss'
})
export class BiggestDays implements OnInit {
  loading = true;
  error = '';

  historicalTracks: HistoricalTrack[] = [];
  topDays: SongDay[] = [];
  songPeaks: SongPeak[] = [];
  combinedDays: CombinedDay[] = [];

  constructor(private cdr: ChangeDetectorRef) {}

  async ngOnInit(): Promise<void> {
    await this.loadHistoricalData();
  }

  async loadHistoricalData(): Promise<void> {
    try {
      const response = await fetch(
        new URL('data/historical.json', document.baseURI)
      );

      if (!response.ok) {
        throw new Error('Could not load historical Spotify data.');
      }

      const data: HistoricalTrack[] = await response.json();

      this.historicalTracks = data;

      this.calculateSongDays();
      this.calculateSongPeaks();
      this.calculateCombinedDays();

      this.error = '';
    } catch (error) {
      console.error('Historical data loading failed:', error);
      this.error = 'Unable to load historical Spotify data.';
    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }

  private calculateSongDays(): void {
    const records: SongDay[] = [];

    for (const track of this.historicalTracks) {
      for (const day of track.dailyStreams ?? []) {
        if (typeof day.streams !== 'number' || !Number.isFinite(day.streams)) {
          continue;
        }

        records.push({
          trackId: track.trackId,
          trackName: track.trackName,
          date: day.date,
          streams: day.streams
        });
      }
    }

    this.topDays = records
      .sort((a, b) => b.streams - a.streams)
      .slice(0, 100);
  }

  private calculateSongPeaks(): void {
    const peaks: SongPeak[] = [];

    for (const track of this.historicalTracks) {
      const recordedDays = (track.dailyStreams ?? [])
        .filter(
          day =>
            typeof day.streams === 'number' &&
            Number.isFinite(day.streams)
        )
        .sort((a, b) => b.streams! - a.streams!);

      if (recordedDays.length === 0) {
        continue;
      }

      const peak = recordedDays[0];

      peaks.push({
        trackId: track.trackId,
        trackName: track.trackName,
        date: peak.date,
        streams: peak.streams!
      });
    }

    this.songPeaks = peaks.sort((a, b) => b.streams - a.streams);
  }

  private calculateCombinedDays(): void {
    const totals = new Map<
      string,
      { streams: number; recordedTracks: number }
    >();

    for (const track of this.historicalTracks) {
      for (const day of track.dailyStreams ?? []) {
        if (typeof day.streams !== 'number' || !Number.isFinite(day.streams)) {
          continue;
        }

        const current = totals.get(day.date) ?? {
          streams: 0,
          recordedTracks: 0
        };

        current.streams += day.streams;
        current.recordedTracks += 1;

        totals.set(day.date, current);
      }
    }

    this.combinedDays = Array.from(totals.entries())
      .map(([date, total]) => ({
        date,
        streams: total.streams,
        recordedTracks: total.recordedTracks,
        totalTracks: this.historicalTracks.length,
        complete: total.recordedTracks === this.historicalTracks.length
      }))
      .sort((a, b) => b.streams - a.streams);
  }

  get biggestCombinedDay(): CombinedDay | undefined {
    return this.combinedDays[0];
  }

  get biggestSongDay(): SongDay | undefined {
    return this.topDays[0];
  }

  get biggestSongPeak(): SongPeak | undefined {
    return this.songPeaks[0];
  }

  formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US').format(value);
  }

  formatDate(value: string): string {
    if (!value) return 'Unknown date';

    const [year, month, day] = value.split('-').map(Number);

    return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }

  spotifyTrackUrl(trackId: string): string {
    return `https://open.spotify.com/track/${encodeURIComponent(trackId)}`;
  }
}
