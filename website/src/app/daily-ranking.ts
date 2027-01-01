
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

      const row: RankingRow = {
        rank: 0,
        movement: '—',
        movementType: 'unknown',
        track,
        dailyStreams: currentDay.streams,
        totalStreams: track.playcount ?? 0,
        changePercent,
        streamDifference: difference
      };

      if (previousRank !== undefined) {
        row.movement = '—';
        row.movementType = 'same';
      } else if (firstDate === this.selectedDate) {
        row.movement = 'NEW';
        row.movementType = 'new';
      }

      rows.push(row);
    }

    rows.sort((a, b) => b.dailyStreams - a.dailyStreams);

    rows.forEach((row, index) => {
      row.rank = index + 1;

      const previousRank = previousPositions.get(row.track.id);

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
    const headerHeight = 390;
    const tableHeaderHeight = 62;
    const rowHeight = 58;
    const footerHeight = 175;

    const height =
      headerHeight +
      tableHeaderHeight +
      this.ranking.length * rowHeight +
      footerHeight;

    canvas.width = width;
    canvas.height = height;

    // Colour palette: cherry, burgundy, rose and ivory.
    const colors = {
      burgundy: '#35101D',
      cherry: '#641D35',
      rose: '#B76C80',
      paleRose: '#E8C6CD',
      ivory: '#F7F0E9',
      white: '#FFFCF8',
      text: '#45232E',
      muted: '#987D80',
      green: '#477C62',
      red: '#B44E68',
      lavender: '#A18AAB'
    };

    // Main ivory background.
    ctx.fillStyle = colors.ivory;
    ctx.fillRect(0, 0, width, height);

    // Header gradient.
    const gradient = ctx.createLinearGradient(0, 0, width, 350);
    gradient.addColorStop(0, colors.burgundy);
    gradient.addColorStop(0.58, colors.cherry);
    gradient.addColorStop(1, '#813A50');

    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, headerHeight);

    // Decorative editorial shapes.
    ctx.globalAlpha = 0.10;
    ctx.fillStyle = '#FFFFFF';

    ctx.beginPath();
    ctx.arc(1600, 45, 280, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(1740, 315, 175, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = 1;

    // Thin rose accent.
    ctx.fillStyle = colors.paleRose;
    ctx.fillRect(75, 58, 58, 5);

    // Branding.
    ctx.textAlign = 'left';
    ctx.fillStyle = colors.paleRose;
    ctx.font = 'bold 21px Arial';
    ctx.fillText('ADÉLA  /  SPOTIFY STATISTICS', 75, 105);

    // Main title.
    ctx.fillStyle = colors.white;
    ctx.font = 'bold 76px Georgia';
    ctx.fillText('DAILY RANKING', 72, 205);

    // Subtitle.
    ctx.fillStyle = '#F0DDE0';
    ctx.font = '22px Arial';
    ctx.fillText(
      'THE DAILY STREAMING REPORT',
      78,
      252
    );

    // Date pill.
    ctx.fillStyle = 'rgba(255,255,255,0.13)';
    this.roundRect(ctx, 75, 282, 340, 52, 12);

    ctx.fillStyle = colors.white;
    ctx.font = 'bold 20px Arial';
    ctx.fillText(this.formatDate(this.selectedDate).toUpperCase(), 96, 315);

    // Summary panel: daily streams.
    ctx.fillStyle = 'rgba(255,255,255,0.11)';
    this.roundRect(ctx, 1050, 105, 300, 175, 18);

    ctx.fillStyle = colors.paleRose;
    ctx.font = 'bold 17px Arial';
    ctx.fillText('TOTAL DAILY STREAMS', 1080, 151);

    ctx.fillStyle = colors.white;
    ctx.font = 'bold 40px Arial';
    ctx.fillText(
      this.formatNumber(this.totalDailyStreams),
      1080,
      213
    );

    ctx.fillStyle = '#E8C6CD';
    ctx.font = '16px Arial';
    ctx.fillText(`${this.totalTracks} SONGS RANKED`, 1080, 249);

    // Summary panel: net difference.
    ctx.fillStyle = 'rgba(255,255,255,0.11)';
    this.roundRect(ctx, 1380, 105, 345, 175, 18);

    ctx.fillStyle = colors.paleRose;
    ctx.font = 'bold 17px Arial';
    ctx.fillText('NET DAILY CHANGE', 1410, 151);

    const differenceColor =
      this.totalStreamDifference > 0
        ? '#BDE6C9'
        : this.totalStreamDifference < 0
          ? '#FFC4D0'
          : colors.white;

    ctx.fillStyle = differenceColor;
    ctx.font = 'bold 40px Arial';
    ctx.fillText(
      this.formatSignedNumber(this.totalStreamDifference),
      1410,
      213
    );

    ctx.fillStyle = '#E8C6CD';
    ctx.font = '16px Arial';
    ctx.fillText(
      `${this.tracksWithChanges} TRACKS WITH COMPARABLE DATA`,
      1410,
      249
    );

    // Table header.
    const tableTop = headerHeight;

    ctx.fillStyle = colors.burgundy;
    ctx.fillRect(0, tableTop, width, tableHeaderHeight);

    ctx.font = 'bold 16px Arial';
    ctx.fillStyle = '#E8C6CD';

    ctx.textAlign = 'left';
    ctx.fillText('RANK', 75, tableTop + 38);
    ctx.fillText('MOVEMENT', 170, tableTop + 38);
    ctx.fillText('SONG', 360, tableTop + 38);

    ctx.textAlign = 'right';
    ctx.fillText('DAILY STREAMS', 1000, tableTop + 38);
    ctx.fillText('TOTAL STREAMS', 1240, tableTop + 38);
    ctx.fillText('CHANGE %', 1470, tableTop + 38);
    ctx.fillText('STREAM DIFFERENCE', 1725, tableTop + 38);

    // Ranking rows.
    this.ranking.forEach((row, index) => {
      const y = tableTop + tableHeaderHeight + index * rowHeight;
      const textY = y + 37;

      ctx.fillStyle = index % 2 === 0
        ? colors.white
        : '#F0E6E0';

      ctx.fillRect(0, y, width, rowHeight);

      // Row divider.
      ctx.strokeStyle = '#E5D6D0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(70, y + rowHeight);
      ctx.lineTo(1730, y + rowHeight);
      ctx.stroke();

      // Rank.
      ctx.textAlign = 'left';
      ctx.fillStyle = index < 3 ? colors.cherry : colors.text;
      ctx.font = 'bold 23px Georgia';
      ctx.fillText(String(row.rank).padStart(2, '0'), 78, textY);

      // Movement.
      ctx.font = 'bold 17px Arial';

      switch (row.movementType) {
        case 'up':
          ctx.fillStyle = colors.green;
          break;
        case 'down':
          ctx.fillStyle = colors.red;
          break;
        case 'new':
          ctx.fillStyle = colors.lavender;
          break;
        default:
          ctx.fillStyle = colors.muted;
      }

      ctx.fillText(row.movement, 170, textY);

      // Song title.
      ctx.fillStyle = colors.text;
      ctx.font = 'bold 21px Arial';
      this.drawFittedText(ctx, row.track.name, 360, textY, 480);

      // Daily streams.
      ctx.textAlign = 'right';
      ctx.fillStyle = colors.text;
      ctx.font = 'bold 20px Arial';
      ctx.fillText(
        this.formatNumber(row.dailyStreams),
        1000,
        textY
      );

      // Total streams.
      ctx.fillStyle = '#806B6D';
      ctx.font = '18px Arial';
      ctx.fillText(
        this.formatNumber(row.totalStreams),
        1240,
        textY
      );

      // Percentage change.
      ctx.font = 'bold 18px Arial';

      if (row.changePercent !== null) {
        ctx.fillStyle = row.changePercent > 0
          ? colors.green
          : row.changePercent < 0
            ? colors.red
            : colors.muted;

        const sign = row.changePercent > 0 ? '+' : '';

        ctx.fillText(
          `${sign}${row.changePercent.toFixed(2)}%`,
          1470,
          textY
        );
      } else {
        ctx.fillStyle = '#B4A4A0';
        ctx.fillText('—', 1470, textY);
      }

      // Absolute stream difference.
      ctx.font = 'bold 18px Arial';

      if (row.streamDifference !== null) {
        ctx.fillStyle = row.streamDifference > 0
          ? colors.green
          : row.streamDifference < 0
            ? colors.red
            : colors.muted;

        ctx.fillText(
          this.formatSignedNumber(row.streamDifference),
          1725,
          textY
        );
      } else {
        ctx.fillStyle = '#B4A4A0';
        ctx.fillText('—', 1725, textY);
      }
    });

    // Footer.
    const footerY =
      tableTop + tableHeaderHeight + this.ranking.length * rowHeight;

    ctx.fillStyle = colors.burgundy;
    ctx.fillRect(0, footerY, width, footerHeight);

    ctx.fillStyle = colors.paleRose;
    ctx.fillRect(75, footerY + 43, 48, 4);

    ctx.textAlign = 'left';
    ctx.fillStyle = colors.white;
    ctx.font = 'bold 21px Georgia';
    ctx.fillText('ADÉLA SPOTIFY STATISTICS', 75, footerY + 88);

    ctx.fillStyle = '#D9B9C0';
    ctx.font = '16px Arial';
    ctx.fillText(
      'DAILY STREAMING PERFORMANCE  ·  SOURCE: SPOTIFY',
      75,
      footerY + 119
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = colors.white;
    ctx.font = 'bold 23px Arial';
    ctx.fillText('TWITTER / X', 1725, footerY + 82);

    ctx.fillStyle = colors.paleRose;
    ctx.font = 'bold 22px Arial';
    ctx.fillText('@SpotifyAdelka', 1725, footerY + 116);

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
