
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
  changePercent?: number | null;
}

interface HistoricalTrack {
  trackId: string;
  trackName?: string;
  dailyStreams: HistoricalDay[];
}

interface HistoricalData {
  tracks: HistoricalTrack[];
}

@Component({
  selector: 'app-share-card',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './share-card.html',
  styleUrl: './share-card.scss'
})
export class ShareCard implements OnInit, OnDestroy, AfterViewInit {

  @ViewChild('shareCanvas')
  canvasRef?: ElementRef<HTMLCanvasElement>;

  track: SpotifyTrack | null = null;

  historyDays: (HistoricalDay & { streams: number })[] = [];

  selectedDate = '';

  loading = true;
  error = '';
  rendering = false;

  palette = {
    background: '#39233f',
    accent: '#a978b8',
    text: '#ffffff'
  };

  private routeSubscription?: Subscription;

  private canvasReady = false;

  private artworkImage?: HTMLImageElement;

  constructor(
    private route: ActivatedRoute,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.routeSubscription = this.route.paramMap.subscribe(params => {
      const id = params.get('id');

      if (id) {
        this.loadData(id);
      } else {
        this.loading = false;
        this.error = 'No track ID was provided.';
      }
    });
  }

  ngAfterViewInit(): void {
    this.canvasReady = true;
    this.renderCard();
  }

  ngOnDestroy(): void {
    this.routeSubscription?.unsubscribe();
  }

  async loadData(id: string): Promise<void> {
    this.loading = true;
    this.error = '';
    this.track = null;
    this.historyDays = [];

    try {
      const playlistResponse = await fetch(
        new URL('data/playlist.json', document.baseURI),
        { cache: 'no-store' }
      );

      if (!playlistResponse.ok) {
        throw new Error('Could not load playlist data.');
      }

      const playlist: PlaylistData = await playlistResponse.json();

      const track = playlist.tracks.find(item => item.id === id);

      if (!track) {
        throw new Error('Track not found.');
      }

      this.track = track;

      const historyResponse = await fetch(
        new URL('data/historical.json', document.baseURI),
        { cache: 'no-store' }
      );

      if (!historyResponse.ok) {
        throw new Error('Could not load daily streaming history.');
      }

      const history: HistoricalData = await historyResponse.json();

      const historicalTrack = history.tracks.find(
        item => item.trackId === id
      );

      if (!historicalTrack) {
        throw new Error('No daily history exists for this track.');
      }

      this.historyDays = historicalTrack.dailyStreams
  .filter(
    (day): day is HistoricalDay & { streams: number } =>
      day.streams !== null &&
      Number.isFinite(day.streams)
  )
  .sort((a, b) => b.date.localeCompare(a.date));

      if (this.historyDays.length === 0) {
        throw new Error('No daily stream records are available yet.');
      }

      this.selectedDate = this.historyDays[0].date;

      await this.loadArtwork();

      this.loading = false;
      this.cdr.detectChanges();

      setTimeout(() => this.renderCard(), 50);

    } catch (err) {
      console.error('Share card loading error:', err);

      this.error = err instanceof Error
        ? err.message
        : 'Unable to create this share card.';

      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async loadArtwork(): Promise<void> {
    if (!this.track?.artwork) {
      this.artworkImage = undefined;
      return;
    }

    const image = new Image();

    image.crossOrigin = 'anonymous';

    this.artworkImage = await new Promise<HTMLImageElement | undefined>(
      resolve => {
        image.onload = () => resolve(image);
        image.onerror = () => resolve(undefined);
        image.src = this.track!.artwork;
      }
    );

    if (this.artworkImage) {
      this.extractColors(this.artworkImage);
    }
  }

  extractColors(image: HTMLImageElement): void {
    try {
      const sample = document.createElement('canvas');

      sample.width = 40;
      sample.height = 40;

      const context = sample.getContext('2d');

      if (!context) {
        return;
      }

      context.drawImage(image, 0, 0, 40, 40);

      const pixels = context.getImageData(
        0, 0, 40, 40
      ).data;

      const colors: {
        [key: string]: number;
      } = {};

      for (let i = 0; i < pixels.length; i += 16) {
        const r = pixels[i];
        const g = pixels[i + 1];
        const b = pixels[i + 2];
        const alpha = pixels[i + 3];

        if (alpha < 200) {
          continue;
        }

        const brightness = (r + g + b) / 3;

        if (brightness < 25 || brightness > 235) {
          continue;
        }

        const color = [
          Math.round(r / 32) * 32,
          Math.round(g / 32) * 32,
          Math.round(b / 32) * 32
        ].join(',');

        colors[color] = (colors[color] || 0) + 1;
      }

      const dominant = Object.entries(colors)
        .sort((a, b) => b[1] - a[1])[0];

      if (!dominant) {
        return;
      }

      const [r, g, b] = dominant[0].split(',').map(Number);

      this.palette = {
        background: this.toHex(
          Math.round(r * 0.42),
          Math.round(g * 0.42),
          Math.round(b * 0.42)
        ),
        accent: this.toHex(r, g, b),
        text: '#ffffff'
      };

    } catch (error) {
      console.warn(
        'Artwork colours could not be extracted. Using the default palette.',
        error
      );
    }
  }

  private toHex(r: number, g: number, b: number): string {
    return '#' + [r, g, b]
      .map(value => Math.max(0, Math.min(255, value))
        .toString(16)
        .padStart(2, '0'))
      .join('');
  }

  get selectedDay(): (HistoricalDay & { streams: number }) | undefined {
  return this.historyDays.find(
    day => day.date === this.selectedDate
  );
}

  get selectedChange(): number | null {
    const day = this.selectedDay;

    if (!day) {
      return null;
    }

    if (
      day.changePercent !== null &&
      day.changePercent !== undefined &&
      Number.isFinite(day.changePercent)
    ) {
      return day.changePercent;
    }

    const previousDate = this.getPreviousDate(day.date);

    const previousDay = this.historyDays.find(
      item => item.date === previousDate
    );

    if (!previousDay || !previousDay.streams) {
      return null;
    }

    return (
      (day.streams - previousDay.streams) /
      previousDay.streams
    ) * 100;
  }

  onDateChange(date: string): void {
    this.selectedDate = date;
    this.renderCard();
  }

  private getPreviousDate(date: string): string {
    const previous = new Date(`${date}T12:00:00`);

    previous.setDate(previous.getDate() - 1);

    const year = previous.getFullYear();
    const month = String(previous.getMonth() + 1).padStart(2, '0');
    const day = String(previous.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }

  renderCard(): void {
    if (
      !this.canvasReady ||
      !this.canvasRef ||
      !this.track ||
      !this.selectedDay
    ) {
      return;
    }

    const canvas = this.canvasRef.nativeElement;
    const ctx = canvas.getContext('2d');

    if (!ctx) {
      return;
    }

    this.rendering = true;

    const width = 1200;
    const height = 675;

    canvas.width = width;
    canvas.height = height;

    const background = this.palette.background;
    const accent = this.palette.accent;

    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);

    const gradient = ctx.createLinearGradient(
      0, 0, width, height
    );

    gradient.addColorStop(0, background);
    gradient.addColorStop(1, this.palette.accent);

    ctx.globalAlpha = 0.45;
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = 1;

    // Decorative background shapes.
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(1080, 40, 260, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(20, 680, 240, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Album artwork.
    const imageX = 55;
    const imageY = 82;
    const imageSize = 480;

    if (this.artworkImage) {
      ctx.save();

      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 35;
      ctx.shadowOffsetY = 15;

      ctx.drawImage(
        this.artworkImage,
        imageX,
        imageY,
        imageSize,
        imageSize
      );

      ctx.restore();
    } else {
      ctx.fillStyle = accent;
      ctx.fillRect(imageX, imageY, imageSize, imageSize);

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 150px Arial';
      ctx.textAlign = 'center';

      ctx.fillText(
        this.track.name.charAt(0).toUpperCase(),
        imageX + imageSize / 2,
        imageY + 285
      );
    }

    const textX = 600;

    // Branding.
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 27px Arial';
    ctx.fillText('ADÉLA SPOTIFY', textX, 92);

    ctx.globalAlpha = 0.75;
    ctx.font = '22px Arial';
    ctx.fillText('@SpotifyAdelka', textX, 127);
    ctx.globalAlpha = 1;

    // Song name.
    ctx.font = 'bold 53px Arial';
    this.drawWrappedText(
      ctx,
      this.track.name,
      textX,
      215,
      530,
      62,
      2
    );

    // Album.
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.78;
    ctx.font = '27px Arial';
    ctx.fillText(this.track.album, textX, 330);
    ctx.globalAlpha = 1;

    // Daily streams.
    ctx.font = 'bold 24px Arial';
    ctx.fillText('DAILY SPOTIFY STREAMS', textX, 405);

    ctx.font = 'bold 75px Arial';
    ctx.fillText(
      this.formatNumber(this.selectedDay.streams),
      textX,
      495
    );

    // Daily percentage change.
    const change = this.selectedChange;

    ctx.font = 'bold 34px Arial';

    if (change !== null) {
      const sign = change > 0 ? '+' : '';

      ctx.fillStyle = change > 0
        ? '#c7ffda'
        : change < 0
          ? '#ffd0d0'
          : '#ffffff';

      ctx.fillText(
        `${sign}${change.toFixed(2)}%`,
        textX,
        555
      );
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillText('Change unavailable', textX, 555);
    }

    // Date.
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.78;
    ctx.font = '23px Arial';

    ctx.fillText(
      this.formatDate(this.selectedDate),
      textX,
      610
    );

    ctx.globalAlpha = 1;

    // Footer.
    ctx.fillStyle = '#ffffff';
    ctx.globalAlpha = 0.75;
    ctx.font = 'bold 19px Arial';

    ctx.fillText(
      'ADÉLA SPOTIFY STATISTICS',
      55,
      635
    );

    ctx.textAlign = 'right';

    ctx.fillText(
      'X / @SpotifyAdelka',
      1145,
      635
    );

    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;

    this.rendering = false;
    this.cdr.detectChanges();
  }

  private drawWrappedText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight: number,
    maxLines: number
  ): void {
    const words = text.split(' ');
    let line = '';
    let lines = 0;

    for (const word of words) {
      const testLine = line ? `${line} ${word}` : word;

      if (
        ctx.measureText(testLine).width > maxWidth &&
        line
      ) {
        ctx.fillText(line, x, y + lines * lineHeight);

        lines++;
        line = word;

        if (lines >= maxLines) {
          break;
        }
      } else {
        line = testLine;
      }
    }

    if (lines < maxLines && line) {
      ctx.fillText(line, x, y + lines * lineHeight);
    }
  }

  downloadCard(): void {
    if (!this.canvasRef || !this.track || !this.selectedDay) {
      return;
    }

    const canvas = this.canvasRef.nativeElement;

    try {
      const link = document.createElement('a');

      link.download =
        `ADELA-${this.track.name.replace(/[^a-z0-9]/gi, '-')}-${this.selectedDate}.png`;

      link.href = canvas.toDataURL('image/png');

      link.click();

    } catch (error) {
      console.error('PNG download failed:', error);

      this.error =
        'The artwork could not be included in the PNG. Try again or check the artwork image permissions.';
    }
  }

  formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US').format(value || 0);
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
}
