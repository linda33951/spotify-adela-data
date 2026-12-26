
import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import {
  NavigationEnd,
  Router,
  RouterLink,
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

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink],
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
  this.isTrackPage =
    this.router.url.startsWith('/track/') ||
    this.router.url.startsWith('/biggest-days');
}

  ngOnInit(): void {
    this.loadPlaylist();
  }

  async loadPlaylist(): Promise<void> {
    try {
      const response = await fetch(new URL('data/playlist.json', document.baseURI));

      if (!response.ok) {
        throw new Error('Could not load playlist data.');
      }

      const data: PlaylistData = await response.json();

      this.tracks = [...data.tracks].sort(
        (a, b) => b.playcount - a.playcount
      );

      this.updatedAt = data.updatedAt;
      this.error = '';

      console.log('ADÉLA data loaded:', this.tracks.length, 'tracks');

    } catch (error) {
      console.error('Playlist loading failed:', error);

      this.error = 'Unable to load Spotify data. Please check the playlist JSON file.';

    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }

  get filteredTracks(): SpotifyTrack[] {
    const query = this.searchTerm.toLowerCase().trim();

    if (!query) return this.tracks;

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

  onSearch(event: Event): void {
    this.searchTerm = (event.target as HTMLInputElement).value;
  }
}
