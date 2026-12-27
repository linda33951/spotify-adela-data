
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
  changePercent?: number | null;
}

interface DisplayHistoryDay {
  date: string;
  streams: number;
  changePercent?: number | null;
}

interface HistoricalTrack {
  trackId: string;
  trackName: string;
  dailyStreams: HistoricalDay[];
  allTimePeak?: number;
}

interface HistoricalData {
  source?: string;
  dailyStreamsYear?: number;
  dateRange?: {
    start: string;
    end: string;
  };
  trackCount?: number;
  daysPerTrack?: number;
  tracks: HistoricalTrack[];
}

interface BiggestDay {
  date: string | null;
  streams: number;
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

  historyDays: DisplayHistoryDay[] = [];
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
    this.historyLoading = true;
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
      this.historyLoading = false;
      this.cdr.markForCheck();
    }
  }

  async loadBiggestDay(trackId: string): Promise<void> {
    this.biggestDayLoading = true;
    this.historyLoading = true;
    this.biggestDay = null;
    this.historyDays = [];

    try {
      // Load the saved all-time peak.
      const biggestResponse = await fetch(
        new URL('data/biggest.json', document.baseURI)
      );

      if (biggestResponse.ok) {
        const biggestData: BiggestData = await biggestResponse.json();
        const savedPeak = biggestData.tracks?.[trackId];

        if (savedPeak && typeof savedPeak.streams === 'number') {
          this.biggestDay = {
            streams: savedPeak.streams,
            date: savedPeak.date ?? null
          };
        }

        console.log('Saved peak:', savedPeak);
      }

      // Load historical daily streams.
      const historicalResponse = await fetch(
        new URL('data/historical.json', document.baseURI)
      );

      if (!historicalResponse.ok) {
        throw new Error(
          `Could not load historical.json: ${historicalResponse.status}`
        );
      }

      const historicalData: HistoricalData =
        await historicalResponse.json();

      const historicalTrack = historicalData.tracks?.find(
        (item: HistoricalTrack) => item.trackId === trackId
      );

      const recordedDays: DisplayHistoryDay[] =
        (historicalTrack?.dailyStreams ?? [])
          .filter(
            (day: HistoricalDay): day is HistoricalDay & { streams: number } =>
              typeof day.streams === 'number'
          )
          .map((day: HistoricalDay) => ({
            date: day.date,
            streams: day.streams as number,
            changePercent: day.changePercent ?? null
          }))
          .sort((a, b) => b.date.localeCompare(a.date));

      // Show the latest 30 recorded days.
      this.historyDays = recordedDays.slice(0, 30);

      // Find the highest daily value in historical data.
      const historicalPeak = [...recordedDays]
        .sort((a, b) => b.streams - a.streams)[0];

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

      console.log('Historical days:', this.historyDays.length);
      console.log('Final peak displayed:', this.biggestDay);

    } catch (error) {
      console.error('Historical data loading failed:', error);
    } finally {
      this.biggestDayLoading = false;
      this.historyLoading = false;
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
