
import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

interface DailyStream {
  date: string;
  streams: number | null;
}

interface HistoricalTrack {
  trackId: string;
  trackName: string;
  dailyStreams: DailyStream[];
}

interface HistoricalData {
  source: string;
  dailyStreamsYear: number;
  dateRange: {
    start: string;
    end: string;
  };
  tracks: HistoricalTrack[];
}

@Component({
  selector: 'app-comparison-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './comparison-page.html',
  styleUrl: './comparison-page.scss'
})
export class ComparisonPage implements OnInit {

  tracks: HistoricalTrack[] = [];

  selectedTrackA = '';
  selectedTrackB = '';

  loading = true;
  error = '';

  year = new Date().getFullYear();

  private readonly chartWidth = 1000;
  private readonly chartHeight = 400;
  private readonly left = 75;
  private readonly right = 970;
  private readonly top = 35;
  private readonly bottom = 345;

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.loadHistory();
  }

  async loadHistory(): Promise<void> {
    try {
      const url = new URL('data/historical.json', document.baseURI);
      url.searchParams.set('_cache', Date.now().toString());

      const response = await fetch(url, { cache: 'no-store' });

      if (!response.ok) {
        throw new Error('Could not load historical stream data.');
      }

      const data: HistoricalData = await response.json();

      this.year = data.dailyStreamsYear;

      this.tracks = [...data.tracks]
        .sort((a, b) => this.totalStreams(b) - this.totalStreams(a));

      if (this.tracks.length < 2) {
        throw new Error('At least two songs are needed for comparison.');
      }

      this.selectedTrackA = this.tracks[0].trackId;
      this.selectedTrackB = this.tracks[1].trackId;

      this.error = '';

    } catch (error) {
      console.error('Comparison page loading failed:', error);
      this.error = 'Unable to load daily stream history.';
    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }

  get trackA(): HistoricalTrack | undefined {
    return this.tracks.find(track => track.trackId === this.selectedTrackA);
  }

  get trackB(): HistoricalTrack | undefined {
    return this.tracks.find(track => track.trackId === this.selectedTrackB);
  }

  get chartDates(): string[] {
    const dates = new Set<string>();

    this.trackA?.dailyStreams.forEach(day => dates.add(day.date));
    this.trackB?.dailyStreams.forEach(day => dates.add(day.date));

    return [...dates].sort();
  }

  get maxStreams(): number {
    const values = [
      ...(this.trackA?.dailyStreams ?? []),
      ...(this.trackB?.dailyStreams ?? [])
    ]
      .map(day => day.streams)
      .filter((value): value is number =>
        value !== null && Number.isFinite(value)
      );

    return Math.max(...values, 1);
  }

  get latestComparisonDate(): string {
    return [...this.chartDates].reverse().find(date =>
      this.getStreams(this.trackA, date) !== null &&
      this.getStreams(this.trackB, date) !== null
    ) ?? '';
  }

  get latestStreamsA(): number | null {
    return this.getStreams(this.trackA, this.latestComparisonDate);
  }

  get latestStreamsB(): number | null {
    return this.getStreams(this.trackB, this.latestComparisonDate);
  }

  get difference(): number | null {
    if (this.latestStreamsA === null || this.latestStreamsB === null) {
      return null;
    }

    return this.latestStreamsA - this.latestStreamsB;
  }

  get winner(): string {
    if (this.difference === null || this.difference === 0) {
      return 'Tie';
    }

    return this.difference > 0
      ? this.trackA?.trackName ?? 'Song A'
      : this.trackB?.trackName ?? 'Song B';
  }

  get winnerDescription(): string {
    if (this.difference === null) {
      return 'No shared daily data available';
    }

    if (this.difference === 0) {
      return 'Both songs received the same streams';
    }

    return `${this.formatNumber(Math.abs(this.difference))} more streams`;
  }

  get dateLabels(): { label: string; x: number }[] {
    const dates = this.chartDates;

    if (!dates.length) {
      return [];
    }

    const indexes = [...new Set([
      0,
      Math.floor((dates.length - 1) / 2),
      dates.length - 1
    ])];

    return indexes.map(index => ({
      label: this.formatShortDate(dates[index]),
      x: this.getX(index, dates.length)
    }));
  }

  get gridValues(): number[] {
    return [1, 0.75, 0.5, 0.25, 0].map(
      fraction => Math.round(this.maxStreams * fraction)
    );
  }

  get gridPositions(): number[] {
    return [1, 0.75, 0.5, 0.25, 0].map(
      fraction => this.bottom - fraction * (this.bottom - this.top)
    );
  }

  get pathA(): string {
    return this.getPath(this.trackA);
  }

  get pathB(): string {
    return this.getPath(this.trackB);
  }

  private getPath(track?: HistoricalTrack): string {
    if (!track) {
      return '';
    }

    const dates = this.chartDates;
    const values = new Map(
      track.dailyStreams.map(day => [day.date, day.streams])
    );

    let path = '';
    let started = false;

    dates.forEach((date, index) => {
      const streams = values.get(date);

      if (streams === null || streams === undefined) {
        started = false;
        return;
      }

      const x = this.getX(index, dates.length);
      const y = this.getY(streams);

      path += `${started ? ' L' : ' M'} ${x} ${y}`;
      started = true;
    });

    return path.trim();
  }

  private getX(index: number, count: number): number {
    if (count <= 1) {
      return (this.left + this.right) / 2;
    }

    return this.left +
      (index / (count - 1)) * (this.right - this.left);
  }

  private getY(streams: number): number {
    return this.bottom -
      (streams / this.maxStreams) * (this.bottom - this.top);
  }

  getStreams(
    track: HistoricalTrack | undefined,
    date: string
  ): number | null {
    if (!track || !date) {
      return null;
    }

    return track.dailyStreams.find(day => day.date === date)?.streams ?? null;
  }

  totalStreams(track: HistoricalTrack): number {
    return track.dailyStreams.reduce(
      (total, day) => total + (day.streams ?? 0),
      0
    );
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

  formatShortDate(value: string): string {
    if (!value) {
      return '';
    }

    const [year, month, day] = value.split('-').map(Number);

    return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short'
    });
  }

  formatFullDate(value: string): string {
    if (!value) {
      return 'No shared date available';
    }

    const [year, month, day] = value.split('-').map(Number);

    return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'long',
      year: 'numeric'
    });
  }

  trackChanged(): void {
    this.cdr.markForCheck();
  }
}
