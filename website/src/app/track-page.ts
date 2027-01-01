
import {
  Component,
  OnDestroy,
  OnInit,
  ChangeDetectorRef
} from '@angular/core';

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

interface ChartPoint {
  date: string;
  streams: number;
  x: number;
  y: number;
}

interface ChartTick {
  value: number;
  y: number;
}

interface ChartLabel {
  x: number;
  label: string;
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

  // Selected streaming-history chart range.
  chartRangeDays = 30;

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
    this.chartRangeDays = 30;

    try {
      const response = await fetch(
        new URL('data/playlist.json', document.baseURI)
      );

      if (!response.ok) {
        throw new Error(`Playlist request failed: ${response.status}`);
      }

      const data: PlaylistData = await response.json();

      this.updatedAt = data.updatedAt || '';

      const foundTrack = (data.tracks || []).find(
        item => item.id === id
      );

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

    // Also check historical data in case it contains a higher peak.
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

      // Keep all recorded days so the 60D and 90D charts can work.
      this.historyDays = validDays.map(day => {
        const previousDay = validDays.find(
          item => item.date === this.getPreviousDate(day.date)
        );

        let changePercent: number | null = null;

        if (previousDay && previousDay.streams > 0) {
          changePercent =
            ((Number(day.streams) - Number(previousDay.streams)) /
              Number(previousDay.streams)) * 100;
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

  // Returns the selected number of days, ordered oldest to newest.
  get chartDays(): DisplayHistoryDay[] {
    return this.historyDays
      .slice(0, this.chartRangeDays)
      .reverse();
  }

  // Converts daily history into SVG chart coordinates.
  get chartPoints(): ChartPoint[] {
    const days = this.chartDays;

    if (days.length === 0) {
      return [];
    }

    const left = 65;
    const right = 895;
    const top = 22;
    const bottom = 238;

    const maximum = Math.max(
      1,
      ...days.map(day => day.streams)
    );

    return days.map((day, index) => {
      const x = days.length === 1
        ? (left + right) / 2
        : left + (index / (days.length - 1)) * (right - left);

      const y = bottom -
        (day.streams / maximum) * (bottom - top);

      return {
        date: day.date,
        streams: day.streams,
        x,
        y
      };
    });
  }

  // SVG path for the main graph line.
  get chartLinePath(): string {
    const points = this.chartPoints;

    if (points.length === 0) {
      return '';
    }

    return points
      .map((point, index) =>
        `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`
      )
      .join(' ');
  }

  // SVG path for the shaded area underneath the graph.
  get chartAreaPath(): string {
    const points = this.chartPoints;

    if (points.length === 0) {
      return '';
    }

    const bottom = 238;
    const first = points[0];
    const last = points[points.length - 1];

    const line = points
      .map((point, index) =>
        `${index === 0 ? 'L' : 'L'} ${point.x} ${point.y}`
      )
      .join(' ');

    return `M ${first.x} ${bottom} ${line} L ${last.x} ${bottom} Z`;
  }

  // Five evenly spaced Y-axis values.
  get chartYTicks(): ChartTick[] {
    const points = this.chartPoints;

    if (points.length === 0) {
      return [];
    }

    const maximum = Math.max(
      1,
      ...points.map(point => point.streams)
    );

    const roughStep = maximum / 4;
    const magnitude = Math.pow(
      10,
      Math.floor(Math.log10(roughStep || 1))
    );

    const step = Math.ceil(roughStep / magnitude) * magnitude;

    const top = 22;
    const bottom = 238;

    return Array.from({ length: 5 }, (_, index) => {
      const value = step * (4 - index);

      return {
        value,
        y: bottom - (index / 4) * (bottom - top)
      };
    });
  }

  // Five date labels distributed across the X-axis.
  get chartXLabels(): ChartLabel[] {
    const points = this.chartPoints;

    if (points.length === 0) {
      return [];
    }

    const positions = [0, 0.25, 0.5, 0.75, 1];

    const selected = positions.map(position => {
      const index = Math.round(
        position * (points.length - 1)
      );

      const point = points[index];

      return {
        x: point.x,
        label: this.formatAxisDate(point.date)
      };
    });

    // Remove duplicate labels when there are very few data points.
    return selected.filter(
      (item, index, array) =>
        array.findIndex(
          other => other.x === item.x
        ) === index
    );
  }

  setChartRange(days: number): void {
    if (![7, 30, 60, 90].includes(days)) {
      return;
    }

    this.chartRangeDays = days;
    this.cdr.detectChanges();
  }

  formatAxisDate(value: string): string {
    if (!value) {
      return '';
    }

    const date = new Date(`${value}T12:00:00`);

    if (isNaN(date.getTime())) {
      return value;
    }

    return date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric'
    });
  }

  formatAxisNumber(value: number): string {
    return new Intl.NumberFormat('en-US', {
      notation: 'compact',
      maximumFractionDigits: 1
    }).format(value);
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
    return new Intl.NumberFormat('en-US').format(
      Number(value) || 0
    );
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
