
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

interface ChartPoint {
  x: number;
  y: number;
  date: string;
  streams: number;
}

interface ChartTick {
  y: number;
  value: number;
}

interface ChartDateLabel {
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

      // Keep all recorded days so the chart can show up to 90 days.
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

  // -----------------------------
  // Chart controls and calculations
  // -----------------------------

  setChartRange(days: number): void {
    this.chartRangeDays = days;
  }

  get chartDays(): DisplayHistoryDay[] {
    if (!this.historyDays.length) {
      return [];
    }

    const latestDate = new Date(
      `${this.historyDays[0].date}T12:00:00`
    );

    const cutoff = new Date(latestDate);
    cutoff.setDate(cutoff.getDate() - this.chartRangeDays + 1);

    const cutoffString = this.toDateString(cutoff);

    return this.historyDays
      .filter(day => day.date >= cutoffString)
      .slice()
      .reverse();
  }

  get chartPoints(): ChartPoint[] {
    const days = this.chartDays;

    if (!days.length) {
      return [];
    }

    const values = days.map(day => day.streams);
    const maxValue = Math.max(...values, 1);
    const step = this.getChartStep(maxValue);
    const chartMaximum = Math.ceil(maxValue / step) * step;

    const left = 65;
    const right = 895;
    const top = 22;
    const bottom = 238;

    return days.map((day, index) => {
      const x = days.length === 1
        ? (left + right) / 2
        : left + (index / (days.length - 1)) * (right - left);

      const y = bottom - (day.streams / chartMaximum) * (bottom - top);

      return {
        x,
        y,
        date: day.date,
        streams: day.streams
      };
    });
  }

  get chartLinePath(): string {
    return this.chartPoints
      .map((point, index) =>
        `${index === 0 ? 'M' : 'L'} ${point.x} ${point.y}`
      )
      .join(' ');
  }

  get chartAreaPath(): string {
    const points = this.chartPoints;

    if (!points.length) {
      return '';
    }

    const bottom = 238;
    const first = points[0];
    const last = points[points.length - 1];

    return `${this.chartLinePath} L ${last.x} ${bottom} L ${first.x} ${bottom} Z`;
  }

  get chartYTicks(): ChartTick[] {
    const values = this.chartDays.map(day => day.streams);

    if (!values.length) {
      return [];
    }

    const maxValue = Math.max(...values, 1);
    const step = this.getChartStep(maxValue);
    const chartMaximum = Math.ceil(maxValue / step) * step;

    const ticks: ChartTick[] = [];

    for (let i = 0; i <= 4; i++) {
      const value = (chartMaximum / 4) * i;

      ticks.push({
        value,
        y: 238 - (i / 4) * 216
      });
    }

    return ticks;
  }

  get chartXLabels(): ChartDateLabel[] {
    const points = this.chartPoints;

    if (!points.length) {
      return [];
    }

    const count = Math.min(5, points.length);
    const labels: ChartDateLabel[] = [];
    const usedIndexes = new Set<number>();

    for (let i = 0; i < count; i++) {
      const index = count === 1
        ? 0
        : Math.round((i / (count - 1)) * (points.length - 1));

      if (usedIndexes.has(index)) {
        continue;
      }

      usedIndexes.add(index);

      labels.push({
        x: points[index].x,
        label: this.formatAxisDate(points[index].date)
      });
    }

    return labels;
  }

  private getChartStep(maxValue: number): number {
    const rawStep = maxValue / 4;
    const magnitude = Math.pow(
      10,
      Math.floor(Math.log10(rawStep || 1))
    );

    const normalized = rawStep / magnitude;

    let niceStep = 1;

    if (normalized > 5) {
      niceStep = 10;
    } else if (normalized > 2) {
      niceStep = 5;
    } else if (normalized > 1) {
      niceStep = 2;
    }

    return niceStep * magnitude;
  }

  private toDateString(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }

  formatAxisDate(value: string): string {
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
