
import { Component, OnDestroy, OnInit, ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription } from 'rxjs';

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
  updatedAt: string;
  tracks: SpotifyTrack[];
}

interface HistoricalDay {
  date: string;
  streams: number | null;
}

interface HistoricalTrack {
  trackId: string;
  trackName?: string;
  dailyStreams: HistoricalDay[];
}

interface HistoricalData {
  tracks: HistoricalTrack[];
}

interface BiggestDay {
  streams: number;
  date: string | null;
}

interface BiggestTrack {
  streams?: number;
  biggestDay?: number;
  date?: string | null;
  biggestDate?: string | null;
  [key: string]: unknown;
}

interface BiggestData {
  updatedAt?: string;
  tracks: Record<string, BiggestTrack>;
}

interface DisplayHistoryDay {
  date: string;
  streams: number;
  changePercent: number | null;
}

@Component({
  selector: 'app-track-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './track-page.html',
  styleUrl: './track-page.scss'
})
export class TrackPage implements OnInit, OnDestroy {

  track: SpotifyTrack | null = null;

  loading = true;
  error = '';
  updatedAt = '';

  biggestDay: BiggestDay | null = null;
  biggestDayLoading = true;

  historyDays: DisplayHistoryDay[] = [];

  private routeSubscription?: Subscription;

  constructor(
    private route: ActivatedRoute,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.routeSubscription = this.route.paramMap.subscribe(params => {
      const id = params.get('id');

      if (id) {
        this.loadTrack(id);
      } else {
        this.loading = false;
        this.error = 'No track ID was provided.';
        this.cdr.detectChanges();
      }
    });
  }

  ngOnDestroy(): void {
    this.routeSubscription?.unsubscribe();
  }

  async loadTrack(id: string): Promise<void> {
    this.loading = true;
    this.error = '';
    this.track = null;
    this.biggestDay = null;
    this.biggestDayLoading = true;
    this.historyDays = [];

    try {
      const response = await fetch(
        new URL('data/playlist.json', document.baseURI)
      );

      if (!response.ok) {
        throw new Error(`Playlist request failed: ${response.status}`);
      }

      const data: PlaylistData = await response.json();

      this.updatedAt = data.updatedAt || '';

      const foundTrack = (data.tracks || []).find(item => item.id === id);

      if (!foundTrack) {
        this.error = 'Track not found in the Spotify collection.';
        return;
      }

      this.track = foundTrack;

      await Promise.all([
        this.loadBiggestDay(id),
        this.loadHistory(id)
      ]);

    } catch (err) {
      console.error('Track loading error:', err);
      this.error = 'Unable to load this track. Please try again later.';
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async loadBiggestDay(id: string): Promise<void> {
    this.biggestDayLoading = true;

    try {
      const response = await fetch(
        new URL('data/biggest.json', document.baseURI)
      );

      if (response.ok) {
        const data: BiggestData = await response.json();
        const saved = data.tracks?.[id];

        if (saved) {
          const streams = Number(
            saved.streams ?? saved.biggestDay ?? 0
          );

          if (streams > 0) {
            this.biggestDay = {
              streams,
              date: saved.date ?? saved.biggestDate ?? null
            };
          }
        }
      }
    } catch (err) {
      console.warn('Could not load biggest-day data:', err);
    }

    // Check daily history too, in case it contains a higher peak.
    try {
      const response = await fetch(
        new URL('data/historical.json', document.baseURI)
      );

      if (response.ok) {
        const data: HistoricalData = await response.json();
        const historicalTrack = (data.tracks || []).find(
          item => item.trackId === id
        );

        if (historicalTrack) {
          for (const day of historicalTrack.dailyStreams || []) {
            const streams = Number(day.streams) || 0;

            if (
              streams > 0 &&
              (!this.biggestDay || streams > this.biggestDay.streams)
            ) {
              this.biggestDay = {
                streams,
                date: day.date || null
              };
            }
          }
        }
      }
    } catch (err) {
      console.warn('Could not check historical peak:', err);
    }

    this.biggestDayLoading = false;
    this.cdr.detectChanges();
  }

  async loadHistory(id: string): Promise<void> {
    try {
      const response = await fetch(
        new URL('data/historical.json', document.baseURI)
      );

      if (!response.ok) {
        return;
      }

      const data: HistoricalData = await response.json();

      const historicalTrack = (data.tracks || []).find(
        item => item.trackId === id
      );

      if (!historicalTrack) {
        return;
      }

      const validDays = (historicalTrack.dailyStreams || [])
        .filter(
          (day): day is HistoricalDay & { streams: number } =>
            day.streams !== null &&
            day.streams !== undefined &&
            Number.isFinite(Number(day.streams))
        )
        .sort((a, b) => b.date.localeCompare(a.date));

      this.historyDays = validDays
        .slice(0, 30)
        .map((day, index) => {
          const previousDay = validDays.find(
            item => item.date === this.getPreviousDate(day.date)
          );

          let changePercent: number | null = null;

          if (previousDay && previousDay.streams > 0) {
            changePercent =
              ((day.streams - previousDay.streams) /
                previousDay.streams) * 100;
          }

          return {
            date: day.date,
            streams: Number(day.streams),
            changePercent
          };
        });

    } catch (err) {
      console.warn('Could not load streaming history:', err);
    }

    this.cdr.detectChanges();
  }

  private getPreviousDate(date: string): string {
    const previous = new Date(`${date}T12:00:00`);
    previous.setDate(previous.getDate() - 1);

    const year = previous.getFullYear();
    const month = String(previous.getMonth() + 1).padStart(2, '0');
    const day = String(previous.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }

  formatNumber(value: number | null | undefined): string {
    return new Intl.NumberFormat('en-US').format(Number(value) || 0);
  }

  formatCompact(value: number | null | undefined): string {
    return new Intl.NumberFormat('en-US', {
      notation: 'compact',
      maximumFractionDigits: 2
    }).format(Number(value) || 0);
  }

  formatDate(value: string): string {
    if (!value) {
      return 'Unavailable';
    }

    const date = new Date(value);

    if (isNaN(date.getTime())) {
      return 'Unavailable';
    }

    return date.toLocaleString('en-US', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }

  formatDayDate(value: string): string {
    if (!value) {
      return 'Unavailable';
    }

    const date = new Date(`${value}T12:00:00`);

    if (isNaN(date.getTime())) {
      return value;
    }

    return date.toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  }

  formatPercent(value: number | null): string {
    if (value === null || !Number.isFinite(value)) {
      return '—';
    }

    const sign = value > 0 ? '+' : '';

    return `${sign}${value.toFixed(2)}%`;
  }

  percentClass(value: number | null): string {
    if (value === null || !Number.isFinite(value)) {
      return 'percent-neutral';
    }

    if (value > 0) {
      return 'percent-positive';
    }

    if (value < 0) {
      return 'percent-negative';
    }

    return 'percent-neutral';
  }
}
