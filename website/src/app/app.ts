
import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterLinkActive,
  RouterOutlet
} from '@angular/router';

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
  playlistId: string;
  updatedAt: string;
  totalCount: number;
  uniqueTrackCount: number;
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
  source: string;
  dailyStreamsYear: number;
  dateRange: {
    start: string;
    end: string;
  };
  trackCount: number;
  daysPerTrack: number;
  tracks: HistoricalTrack[];
}

interface DailyLeader {
  track: SpotifyTrack;
  streams: number;
  date: string;
}

interface City {
  city: string;
  country: string;
  numberOfListeners: number;
  region?: string;
}

interface AudienceData {
  artistId: string;
  updatedAt: string;
  date: string;
  monthlyListeners: number;
  followers: number;
  worldRank: number;
  topCities: City[];
}

interface AudienceRecord {
  date: string;
  monthlyListeners: number;
  followers: number;
  monthlyListenersChange: number | null;
  followersChange: number | null;
}

interface AudienceHistory {
  artistId: string;
  records: AudienceRecord[];
}

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    RouterLinkActive,
    RouterOutlet
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App implements OnInit {
  tracks: SpotifyTrack[] = [];

  searchTerm = '';

  loading = true;
  error = '';
  updatedAt = '';

  isTrackPage = false;

  audience?: AudienceData;
  audienceLoading = true;
  audienceError = '';

  monthlyListenersChange: number | null = null;
  followersChange: number | null = null;

  dailyLeader?: DailyLeader;
  dailyLoading = true;
  dailyError = '';

  constructor(
    private router: Router,
    private cdr: ChangeDetectorRef
  ) {
    this.updatePage();

    this.router.events.subscribe(event => {
      if (event instanceof NavigationEnd) {
        this.updatePage();
        this.cdr.markForCheck();
      }
    });
  }

  private updatePage(): void {
    this.isTrackPage = this.router.url !== '/';
  }

  private getFreshDataUrl(filename: string): URL {
    const url = new URL(
      `data/${filename}`,
      document.baseURI
    );

    url.searchParams.set('_cache', Date.now().toString());

    return url;
  }

  ngOnInit(): void {
    this.loadPlaylist();
    this.loadAudience();
  }

  async loadPlaylist(): Promise<void> {
    try {
      const response = await fetch(
        this.getFreshDataUrl('playlist.json'),
        { cache: 'no-store' }
      );

      if (!response.ok) {
        throw new Error('Could not load playlist data.');
      }

      const data: PlaylistData = await response.json();

      this.tracks = [...data.tracks].sort(
        (a, b) => b.playcount - a.playcount
      );

      this.updatedAt = data.updatedAt;
      this.error = '';

      await this.loadDailyLeader();

    } catch (error) {
      console.error('Playlist loading failed:', error);

      this.error =
        'Unable to load Spotify data. Please check the playlist JSON file.';

    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }

  async loadAudience(): Promise<void> {
    this.audienceLoading = true;
    this.audienceError = '';

    try {
      const response = await fetch(
        this.getFreshDataUrl('audience.json'),
        { cache: 'no-store' }
      );

      if (!response.ok) {
        throw new Error('Could not load audience data.');
      }

      const data: AudienceData = await response.json();

      if (
        typeof data.monthlyListeners !== 'number' ||
        typeof data.followers !== 'number'
      ) {
        throw new Error('Audience data is missing valid statistics.');
      }

      this.audience = data;

      console.log(
        'Latest audience data loaded:',
        data.monthlyListeners,
        'monthly listeners;',
        data.followers,
        'followers.'
      );

      await this.loadAudienceHistory();

    } catch (error) {
      console.error('Audience loading failed:', error);

      this.audienceError =
        'Audience statistics are currently unavailable.';

    } finally {
      this.audienceLoading = false;
      this.cdr.markForCheck();
    }
  }

  private async loadAudienceHistory(): Promise<void> {
    try {
      const response = await fetch(
        this.getFreshDataUrl('audience-history.json'),
        { cache: 'no-store' }
      );

      if (!response.ok) {
        throw new Error('Could not load audience history.');
      }

      const history: AudienceHistory = await response.json();

      const records = [...history.records].sort(
        (a, b) => a.date.localeCompare(b.date)
      );

      if (records.length === 0) {
        return;
      }

      const latest = records[records.length - 1];

      this.monthlyListenersChange =
        latest.monthlyListenersChange;

      this.followersChange =
        latest.followersChange;

      // Fallback for older history records without stored changes.
      if (records.length >= 2) {
        const previous = records[records.length - 2];

        if (this.monthlyListenersChange === null) {
          this.monthlyListenersChange =
            latest.monthlyListeners - previous.monthlyListeners;
        }

        if (this.followersChange === null) {
          this.followersChange =
            latest.followers - previous.followers;
        }
      }

    } catch (error) {
      console.error('Audience history loading failed:', error);
    }
  }

  private async loadDailyLeader(): Promise<void> {
    this.dailyLoading = true;
    this.dailyError = '';

    try {
      const response = await fetch(
        this.getFreshDataUrl('historical.json'),
        { cache: 'no-store' }
      );

      if (!response.ok) {
        throw new Error('Could not load daily history.');
      }

      const history: HistoricalData = await response.json();

      this.calculateDailyLeader(history);

    } catch (error) {
      console.error('Daily statistics loading failed:', error);

      this.dailyLeader = undefined;
      this.dailyError = 'Daily statistics are currently unavailable.';

    } finally {
      this.dailyLoading = false;
      this.cdr.markForCheck();
    }
  }

  private calculateDailyLeader(history: HistoricalData): void {
    const allDates = history.tracks.flatMap(track =>
      track.dailyStreams
        .filter(day =>
          day.streams !== null &&
          Number.isFinite(day.streams)
        )
        .map(day => day.date)
    );

    if (allDates.length === 0) {
      this.dailyLeader = undefined;
      return;
    }

    const latestDate = allDates.sort().at(-1);

    if (!latestDate) {
      this.dailyLeader = undefined;
      return;
    }

    const candidates = history.tracks
      .map(historyTrack => {
        const dailyEntry = historyTrack.dailyStreams.find(
          day => day.date === latestDate
        );

        if (
          !dailyEntry ||
          dailyEntry.streams === null ||
          !Number.isFinite(dailyEntry.streams)
        ) {
          return undefined;
        }

        const playlistTrack = this.tracks.find(
          track => track.id === historyTrack.trackId
        ) ?? this.tracks.find(
          track =>
            track.name.trim().toLowerCase() ===
            historyTrack.trackName.trim().toLowerCase()
        );

        if (!playlistTrack) {
          return undefined;
        }

        return {
          track: playlistTrack,
          streams: dailyEntry.streams,
          date: latestDate
        };
      })
      .filter(
        (candidate): candidate is DailyLeader =>
          candidate !== undefined
      );

    candidates.sort((a, b) => b.streams - a.streams);

    this.dailyLeader = candidates[0];
  }

  get filteredTracks(): SpotifyTrack[] {
    const query = this.searchTerm.toLowerCase().trim();

    if (!query) {
      return this.tracks;
    }

    return this.tracks.filter(track =>
      track.name.toLowerCase().includes(query) ||
      track.artist.toLowerCase().includes(query) ||
      track.album.toLowerCase().includes(query)
    );
  }

  get totalStreams(): number {
    return this.tracks.reduce(
      (total, track) => total + track.playcount,
      0
    );
  }

  get totalAlbums(): number {
    return new Set(this.tracks.map(track => track.album)).size;
  }

  get topTrack(): SpotifyTrack | undefined {
    return this.tracks[0];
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

  formatChange(value: number | null | undefined): string {
    if (value === null || value === undefined) {
      return 'Daily change unavailable';
    }

    const sign = value > 0 ? '+' : '';

    return `${sign}${this.formatNumber(value)} since previous recorded day`;
  }

  formatDate(value: string): string {
    if (!value) {
      return 'Not available';
    }

    return new Date(value).toLocaleString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  formatStatsDate(value: string): string {
    if (!value) {
      return 'Date unavailable';
    }

    const [year, month, day] = value.split('-').map(Number);

    return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }

  onSearch(event: Event): void {
    this.searchTerm = (event.target as HTMLInputElement).value;
  }
}
