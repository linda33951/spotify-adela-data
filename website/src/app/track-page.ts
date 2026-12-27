
import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

interface SpotifyTrack {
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
}

interface PlaylistData {
  tracks: SpotifyTrack[];
  updatedAt: string;
}

interface HistoricalDay {
  date: string;
  streams: number | null;
}

interface HistoricalTrack {
  trackId: string;
  trackName: string;
  dailyStreams: HistoricalDay[];
  allTimePeak?: number;
}

interface BiggestDay {
  date: string | null;
  streams: number;
}

interface BiggestTrack {
  trackName: string;
  streams: number;
}

interface BiggestData {
  updatedAt: string;
  tracks: Record<string, BiggestTrack>;
}

@Component({
  selector: 'app-track-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './track-page.html',
  styleUrl: './track-page.scss'
})
export class TrackPage implements OnInit {
  track?: SpotifyTrack;
  loading = true;
  error = '';
  updatedAt = '';

  biggestDay: BiggestDay | null = null;
  biggestDayLoading = false;

  historyDays: HistoricalDay[] = [];
  historyLoading = false;

  constructor(
    private route: ActivatedRoute,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      const id = params.get('id');

      if (!id) {
        this.error = 'No track was specified.';
        this.loading = false;
        this.cdr.markForCheck();
        return;
      }

      this.loadTrack(id);
    });
  }

  async loadTrack(id: string): Promise<void> {
    this.loading = true;
    this.error = '';
    this.track = undefined;
    this.biggestDay = null;
    this.historyDays = [];
    this.biggestDayLoading = true;
    this.cdr.markForCheck();

    try {
      const response = await fetch(
        new URL('data/playlist.json', document.baseURI)
      );

      if (!response.ok) {
        throw new Error(
          `Could not load playlist data: ${response.status}`
        );
      }

      const data: PlaylistData = await response.json();

      this.track = data.tracks.find(item => item.id === id);
      this.updatedAt = data.updatedAt;

      if (!this.track) {
        this.error = 'This track could not be found in the collected playlist.';
      } else {
        await this.loadBiggestDay(id);
      }

      console.log('Track loaded:', this.track?.name ?? 'Not found');

    } catch (error) {
      console.error('Track loading failed:', error);
      this.error = 'Unable to load track information.';
    } finally {
      this.loading = false;
      this.biggestDayLoading = false;
      this.cdr.markForCheck();
    }
  }

  async loadBiggestDay(trackId: string): Promise<void> {
    this.biggestDayLoading = true;
    this.biggestDay = null;

    try {
      // Load the saved all-time peak.
      const biggestResponse = await fetch(
        new URL('data/biggest.json', document.baseURI)
      );

      if (!biggestResponse.ok) {
        throw new Error(
          `Could not load biggest.json: ${biggestResponse.status}`
        );
      }

      const biggestData: BiggestData = await biggestResponse.json();

      const savedPeak = biggestData.tracks?.[trackId];

      // Display the saved peak immediately.
      if (savedPeak && typeof savedPeak.streams === 'number') {
        this.biggestDay = {
          streams: savedPeak.streams,
          date: null
        };
      }

      console.log('Saved peak:', savedPeak);

      // Check historical daily data for a newer, higher record.
      // If this file fails to load, the saved peak remains visible.
      try {
        const historicalResponse = await fetch(
          new URL('data/historical.json', document.baseURI)
        );

        if (historicalResponse.ok) {
          const historicalData: HistoricalData =
  await historicalResponse.json();

const historicalTrack = historicalData.tracks.find(
  item => item.trackId === trackId
);

this.historyDays = (historicalTrack?.dailyStreams ?? [])
  .filter(
    (day): day is HistoricalDay & { streams: number } =>
      typeof day.streams === 'number'
  )
  .sort((a, b) => b.date.localeCompare(a.date))
  .slice(0, 30);

          const recordedDays = (historicalTrack?.dailyStreams ?? [])
            .filter(
              (day): day is HistoricalDay & { streams: number } =>
                typeof day.streams === 'number'
            )
            .sort((a, b) => b.streams - a.streams);

          const historicalPeak = recordedDays[0];

          if (
            historicalPeak &&
            (!this.biggestDay ||
              historicalPeak.streams > this.biggestDay.streams)
          ) {
            this.biggestDay = {
              streams: historicalPeak.streams,
              date: historicalPeak.date
            };
          }
        }
      } catch (historyError) {
        console.warn('Historical data unavailable:', historyError);
      }

      console.log('Final peak displayed:', this.biggestDay);

    } catch (error) {
      console.error('Peak loading failed:', error);
      this.biggestDay = null;
    } finally {
      this.biggestDayLoading = false;
      this.cdr.markForCheck();
    }
  }

  formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US').format(value);
  }

  formatCompact(value: number): string {
    return new Intl.NumberFormat('en-US', {
      notation: 'compact',
      maximumFractionDigits: 2
    }).format(value);
  }

  formatDate(value: string): string {
    if (!value) return 'Not available';

    return new Date(value).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  formatDayDate(value: string): string {
    if (!value) return 'Not available';

    const [year, month, day] = value.split('-').map(Number);

    return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }
  formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return '—';
  }

  const sign = value > 0 ? '+' : '';

  return `${sign}${value.toFixed(1)}%`;
}

percentClass(value: number | null | undefined): string {
  if (value === null || value === undefined) {
    return 'neutral';
  }

  if (value > 0) return 'positive';
  if (value < 0) return 'negative';

  return 'neutral';
}
}
