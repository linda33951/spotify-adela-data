
import {
  Component,
  OnInit,
  OnDestroy,
  AfterViewInit,
  ViewChild,
  ElementRef,
  ChangeDetectorRef
} from '@angular/core';

import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

interface SpotifyTrack {
  id: string;
  name: string;
  artist: string;
  album: string;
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
  changePercent?: number | null;
}

interface HistoricalTrack {
  trackId: string;
  trackName: string;
  dailyStreams: HistoricalDay[];
}

interface HistoricalData {
  tracks: HistoricalTrack[];
  updatedAt?: string;
}

interface RankingRow {
  rank: number;
  movement: string;
  movementType: 'up' | 'down' | 'same' | 'new' | 'unknown';
  track: SpotifyTrack;
  dailyStreams: number;
  totalStreams: number;
  changePercent: number | null;
  streamDifference: number | null;
}

@Component({
  selector: 'app-daily-ranking',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './daily-ranking.html',
  styleUrl: './daily-ranking.scss'
})
export class DailyRanking implements OnInit, AfterViewInit, OnDestroy {

  @ViewChild('rankingCanvas')
  canvasRef?: ElementRef<HTMLCanvasElement>;

  tracks: SpotifyTrack[] = [];
  historicalTracks: HistoricalTrack[] = [];

  availableDates: string[] = [];
  selectedDate = '';

  ranking: RankingRow[] = [];

  loading = true;
  error = '';
  rendering = false;

  totalDailyStreams = 0;
  totalStreamDifference = 0;
  tracksWithChanges = 0;

  private canvasReady = false;

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.loadData();
  }

  ngAfterViewInit(): void {
    this.canvasReady = true;
    this.renderRanking();
  }

  ngOnDestroy(): void {
    this.canvasReady = false;
  }

  async loadData(): Promise<void> {
    this.loading = true;
    this.error = '';

    try {
      const [playlistResponse, historyResponse] = await Promise.all([
        fetch(
          new URL('data/playlist.json', document.baseURI),
          { cache: 'no-store' }
        ),
        fetch(
          new URL('data/historical.json', document.baseURI),
          { cache: 'no-store' }
        )
      ]);

      if (!playlistResponse.ok) {
        throw new Error('Could not load Spotify playlist data.');
      }

      if (!historyResponse.ok) {
        throw new Error('Could not load daily streaming history.');
      }

      const playlist: PlaylistData = await playlistResponse.json();
      const history: HistoricalData = await historyResponse.json();

      this.tracks = playlist.tracks ?? [];
      this.historicalTracks = history.tracks ?? [];

      if (this.tracks.length === 0) {
        throw new Error('No Spotify tracks were found.');
      }

      const dates = new Set<string>();

      for (const track of this.historicalTracks) {
        for (const day of track.dailyStreams ?? []) {
          if (
            day.date &&
            typeof day.streams === 'number' &&
            Number.isFinite(day.streams)
          ) {
            dates.add(day.date);
          }
        }
      }

      this.availableDates = [...dates].sort((a, b) =>
        b.localeCompare(a)
      );

      if (this.availableDates.length === 0) {
        throw new Error('No daily streaming history is available yet.');
      }

      this.selectedDate = this.availableDates[0];

      this.buildRanking();

      this.loading = false;
      this.cdr.detectChanges();

      setTimeout(() => this.renderRanking(), 100);

    } catch (err) {
      console.error('Daily ranking loading error:', err);

      this.error = err instanceof Error
        ? err.message
        : 'Unable to load the daily ranking.';

      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  buildRanking(): void {
    if (!this.selectedDate) {
      return;
    }

    const previousDate = this.getPreviousDate(this.selectedDate);

    // Calculate yesterday's ranking independently.
    const previousRanking = this.historicalTracks
      .map(track => {
        const day = track.dailyStreams.find(
          item => item.date === previousDate
        );

        return {
          trackId: track.trackId,
          streams: day?.streams
        };
      })
      .filter(
        item =>
          typeof item.streams === 'number' &&
          Number.isFinite(item.streams)
      )
      .sort((a, b) => (b.streams ?? 0) - (a.streams ?? 0));

    const previousPositions = new Map<string, number>();

    previousRanking.forEach((item, index) => {
      previousPositions.set(item.trackId, index + 1);
    });

    const rows: RankingRow[] = [];

    for (const track of this.tracks) {
      const historicalTrack = this.historicalTracks.find(
        item => item.trackId === track.id
      );

      if (!historicalTrack) {
        continue;
      }

      const currentDay = historicalTrack.dailyStreams.find(
        item => item.date === this.selectedDate
      );

      if (
        !currentDay ||
        typeof currentDay.streams !== 'number' ||
        !Number.isFinite(currentDay.streams)
      ) {
        continue;
      }

      const previousDay = historicalTrack.dailyStreams.find(
        item => item.date === previousDate
      );

      const previousStreams =
        typeof previousDay?.streams === 'number'
          ? previousDay.streams
          : null;

      const difference = previousStreams !== null
        ? currentDay.streams - previousStreams
        : null;

      let changePercent: number | null = null;

      if (
        currentDay.changePercent !== null &&
        currentDay.changePercent !== undefined &&
        Number.isFinite(currentDay.changePercent)
      ) {
        changePercent = currentDay.changePercent;
      } else if (previousStreams !== null && previousStreams > 0) {
        changePercent =
          (currentDay.streams - previousStreams) /
          previousStreams * 100;
      }

      const firstDate = historicalTrack.dailyStreams
        .filter(
          day =>
            typeof day.streams === 'number' &&
            Number.isFinite(day.streams)
        )
        .map(day => day.date)
        .sort()[0];

      const previousRank = previousPositions.get(track.id);

      rows.push({
        rank: 0,
        movement: '—',
        movementType: 'unknown',
        track,
        dailyStreams: currentDay.streams,
        totalStreams: track.playcount ?? 0,
        changePercent,
        streamDifference: difference
      });

      const row = rows[rows.length - 1];

      if (previousRank !== undefined) {
        if (previousRank > 0) {
          const movement = previousRank - (rows.length);

          if (movement > 0) {
            row.movement = `↑ ${movement}`;
            row.movementType = 'up';
          } else if (movement < 0) {
            row.movement = `↓ ${Math.abs(movement)}`;
            row.movementType = 'down';
          } else {
            row.movement = '—';
            row.movementType = 'same';
          }
        }
      } else if (firstDate === this.selectedDate) {
        row.movement = 'NEW';
        row.movementType = 'new';
      }
    }

    rows.sort((a, b) => b.dailyStreams - a.dailyStreams);

    // Assign today's positions and correct movement using final positions.
    const previousPositionMap = new Map(previousPositions);

    rows.forEach((row, index) => {
      row.rank = index + 1;

      const previousRank = previousPositionMap.get(row.track.id);

      if (previousRank !== undefined) {
        const movement = previousRank - row.rank;

        if (movement > 0) {
          row.movement = `↑ ${movement}`;
          row.movementType = 'up';
        } else if (movement < 0) {
          row.movement = `↓ ${Math.abs(movement)}`;
          row.movementType = 'down';
        } else {
          row.movement = '—';
          row.movementType = 'same';
        }
      }
    });

    this.ranking = rows;

    this.totalDailyStreams = rows.reduce(
      (total, row) => total + row.dailyStreams,
      0
    );

    const changedRows = rows.filter(
      row => row.streamDifference !== null
    );

    this.tracksWithChanges = changedRows.length;

    this.totalStreamDifference = changedRows.reduce(
      (total, row) => total + (row.streamDifference ?? 0),
      0
    );

    this.cdr.detectChanges();

    setTimeout(() => this.renderRanking(), 50);
  }

  onDateChange(date: string): void {
    this.selectedDate = date;
    this.buildRanking();
  }

  get totalTracks(): number {
    return this.ranking.length;
  }

  get movementLabel(): string {
    return this.totalStreamDifference > 0
      ? 'STREAMS GAINED'
      : this.totalStreamDifference < 0
        ? 'STREAMS LOST'
        : 'NET STREAM CHANGE';
  }

  renderRanking(): void {
    if (
      !this.canvasReady ||
      !this.canvasRef ||
      this.ranking.length === 0
    ) {
      return;
    }

    const canvas = this.canvasRef.nativeElement;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      return;
    }

    this.rendering = true;

    const width = 1800;
    const headerHeight = 350;
    const rowHeight = 47;
    const footerHeight = 190;
    const height =
      headerHeight +
      this.ranking.length * rowHeight +
      footerHeight;

    canvas.width = width;
    canvas.height = height;

    // Background.
    ctx.fillStyle = '#fbf7f8';
    ctx.fillRect(0, 0, width, height);

    // Header background.
    const gradient = ctx.createLinearGradient(0, 0, width, 300);
    gradient.addColorStop(0, '#4a3150');
    gradient.addColorStop(1, '#795d80');

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, 300);

    // Decorative circles.
    ctx.globalAlpha = 0.08;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(1580, 20, 280, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(100, 300, 180, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Branding.
    ctx.textAlign = 'left';
    ctx.fillStyle = '#e8d7e9';
    ctx.font = 'bold 23px Arial';
    ctx.fillText('ADÉLA SPOTIFY STATISTICS', 75, 75);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 68px Georgia';
    ctx.fillText('DAILY RANKING', 75, 160);

    ctx.fillStyle = '#f0dfee';
    ctx.font = '25px Arial';
    ctx.fillText(
      `TOP ${this.totalTracks} SONGS  ·  SPOTIFY DAILY STREAMS`,
      78,
      210
    );

    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.85;
    ctx.font = '23px Arial';
    ctx.fillText(this.formatDate(this.selectedDate), 78, 255);
    ctx.globalAlpha = 1;

    // Summary badges.
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    this.roundRect(ctx, 1120, 85, 270, 135, 18);
    this.roundRect(ctx, 1415, 85, 300, 135, 18);

    ctx.fillStyle = '#ead9ec';
    ctx.font = 'bold 17px Arial';
    ctx.fillText('TOTAL DAILY STREAMS', 1145, 125);
    ctx.fillText('NET DAILY CHANGE', 1440, 125);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 38px Arial';
    ctx.fillText(
      this.formatNumber(this.totalDailyStreams),
      1145,
      180
    );

    const differenceColor =
      this.totalStreamDifference > 0
        ? '#c9f2d7'
        : this.totalStreamDifference < 0
          ? '#ffd1dc'
          : '#ffffff';

    ctx.fillStyle = differenceColor;
    ctx.fillText(
      this.formatSignedNumber(this.totalStreamDifference),
      1440,
      180
    );

    // Table heading.
    const tableTop = 350;

    ctx.fillStyle = '#eee5ed';
    ctx.fillRect(0, tableTop, width, 48);

    ctx.font = 'bold 17px Arial';
    ctx.fillStyle = '#856d87';

    ctx.textAlign = 'left';
    ctx.fillText('#', 75, tableTop + 30);
    ctx.fillText('MOVEMENT', 145, tableTop + 30);
    ctx.fillText('SONG', 330, tableTop + 30);

    ctx.textAlign = 'right';
    ctx.fillText('DAILY STREAMS', 1000, tableTop + 30);
    ctx.fillText('TOTAL STREAMS', 1230, tableTop + 30);
    ctx.fillText('CHANGE %', 1450, tableTop + 30);
    ctx.fillText('STREAM DIFFERENCE', 1720, tableTop + 30);

    // Ranking rows.
    this.ranking.forEach((row, index) => {
      const y = tableTop + 48 + index * rowHeight;

      ctx.fillStyle = index % 2 === 0
        ? '#fffdfd'
        : '#f8f1f6';

      ctx.fillRect(0, y, width, rowHeight);

      ctx.strokeStyle = '#eee5ed';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(65, y + rowHeight);
      ctx.lineTo(1735, y + rowHeight);
      ctx.stroke();

      const textY = y + 30;

      // Rank.
      ctx.textAlign = 'left';
      ctx.fillStyle = index < 3 ? '#916b98' : '#68586a';
      ctx.font = 'bold 21px Arial';
      ctx.fillText(String(row.rank).padStart(2, '0'), 75, textY);

      // Movement.
      ctx.font = 'bold 17px Arial';

      switch (row.movementType) {
        case 'up':
          ctx.fillStyle = '#398c68';
          break;
        case 'down':
          ctx.fillStyle = '#bd657e';
          break;
        case 'new':
          ctx.fillStyle = '#9874ad';
          break;
        default:
          ctx.fillStyle = '#988a98';
      }

      ctx.fillText(row.movement, 145, textY);

      // Song name.
      ctx.fillStyle = '#554358';
      ctx.font = 'bold 20px Arial';
      this.drawFittedText(
        ctx,
        row.track.name,
        330,
        textY,
        570
      );

      // Daily streams.
      ctx.textAlign = 'right';
      ctx.fillStyle = '#554358';
      ctx.font = 'bold 19px Arial';
      ctx.fillText(
        this.formatNumber(row.dailyStreams),
        1000,
        textY
      );

      // Total streams.
      ctx.fillStyle = '#756778';
      ctx.font = '18px Arial';
      ctx.fillText(
        this.formatNumber(row.totalStreams),
        1230,
        textY
      );

      // Percentage change.
      ctx.font = 'bold 18px Arial';

      if (row.changePercent !== null) {
        ctx.fillStyle = row.changePercent > 0
          ? '#398c68'
          : row.changePercent < 0
            ? '#bd657e'
            : '#887c89';

        const sign = row.changePercent > 0 ? '+' : '';

        ctx.fillText(
          `${sign}${row.changePercent.toFixed(2)}%`,
          1450,
          textY
        );
      } else {
        ctx.fillStyle = '#aa9eaa';
        ctx.fillText('—', 1450, textY);
      }

      // Absolute stream difference.
      ctx.font = 'bold 18px Arial';

      if (row.streamDifference !== null) {
        ctx.fillStyle = row.streamDifference > 0
          ? '#398c68'
          : row.streamDifference < 0
            ? '#bd657e'
            : '#887c89';

        ctx.fillText(
          this.formatSignedNumber(row.streamDifference),
          1720,
          textY
        );
      } else {
        ctx.fillStyle = '#aa9eaa';
        ctx.fillText('—', 1720, textY);
      }
    });

    // Footer summary.
    const footerY =
      tableTop + 48 + this.ranking.length * rowHeight + 35;

    ctx.fillStyle = '#eee5ed';
    ctx.fillRect(65, footerY, width - 130, 2);

    ctx.textAlign = 'left';
    ctx.fillStyle = '#806b82';
    ctx.font = 'bold 18px Arial';
    ctx.fillText(
      `${this.totalTracks} TRACKS INCLUDED`,
      75,
      footerY + 48
    );

    ctx.fillStyle = '#a18fa0';
    ctx.font = '17px Arial';
    ctx.fillText(
      'DAILY STREAMING PERFORMANCE',
      75,
      footerY + 80
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = '#806b82';
    ctx.font = 'bold 21px Arial';
    ctx.fillText(
      'Twitter: @SpotifyAdelka',
      1720,
      footerY + 55
    );

    ctx.fillStyle = '#a18fa0';
    ctx.font = '16px Arial';
    ctx.fillText(
      'ADÉLA SPOTIFY STATISTICS',
      1720,
      footerY + 85
    );

    ctx.textAlign = 'left';

    this.rendering = false;
    this.cdr.detectChanges();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number
  ): void {
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + width - radius, y);
    ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
    ctx.lineTo(x + width, y + height - radius);
    ctx.quadraticCurveTo(
      x + width,
      y + height,
      x + width - radius,
      y + height
    );
    ctx.lineTo(x + radius, y + height);
    ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
    ctx.fill();
  }

  private drawFittedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth: number
  ): void {
    let display = text;

    while (
      display.length > 3 &&
      ctx.measureText(display).width > maxWidth
    ) {
      display = display.slice(0, -1);
    }

    if (display !== text) {
      display = display.slice(0, -1) + '…';
    }

    ctx.textAlign = 'left';
    ctx.fillText(display, x, y);
  }

  downloadRanking(): void {
    if (!this.canvasRef || this.ranking.length === 0) {
      return;
    }

    try {
      const link = document.createElement('a');

      link.download = `ADELA-Daily-Ranking-${this.selectedDate}.png`;
      link.href = this.canvasRef.nativeElement.toDataURL('image/png');

      link.click();
    } catch (error) {
      console.error('Ranking PNG download failed:', error);
      this.error = 'Could not download the ranking image.';
    }
  }

  formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US').format(value || 0);
  }

  formatSignedNumber(value: number): string {
    const sign = value > 0 ? '+' : value < 0 ? '-' : '';

    return sign + this.formatNumber(Math.abs(value));
  }

  formatDate(value: string): string {
    if (!value) {
      return 'Date unavailable';
    }

    const date = new Date(`${value}T12:00:00`);

    return date.toLocaleDateString('en-US', {
      month: 'long',
      day: 'numeric',
      year: 'numeric'
    });
  }

  private getPreviousDate(date: string): string {
    const previous = new Date(`${date}T12:00:00`);
    previous.setDate(previous.getDate() - 1);

    const year = previous.getFullYear();
    const month = String(previous.getMonth() + 1).padStart(2, '0');
    const day = String(previous.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }
}
