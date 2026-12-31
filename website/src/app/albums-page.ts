
import {
  Component,
  OnInit,
  OnDestroy,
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

interface SpotifyAlbum {
  id: string;
  name: string;
  artist: string;
  artwork: string;
  url: string;
  totalStreams: number;
  trackCount: number;
  tracks: SpotifyTrack[];
}

@Component({
  selector: 'app-albums-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './albums-page.html',
  styleUrl: './albums-page.scss'
})
export class AlbumsPage implements OnInit, OnDestroy {

  albums: SpotifyAlbum[] = [];
  loading = true;
  error = '';
  updatedAt = '';

  selectedAlbumId = '';

  private routeSubscription?: Subscription;

  constructor(
    private route: ActivatedRoute,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.routeSubscription = this.route.paramMap.subscribe(params => {
      this.selectedAlbumId = params.get('id') || '';
      this.cdr.detectChanges();
    });

    this.loadAlbums();
  }

  ngOnDestroy(): void {
    this.routeSubscription?.unsubscribe();
  }

  async loadAlbums(): Promise<void> {
    this.loading = true;
    this.error = '';

    try {
      const response = await fetch(
        new URL('data/playlist.json', document.baseURI),
        { cache: 'no-store' }
      );

      if (!response.ok) {
        throw new Error(`Playlist request failed: ${response.status}`);
      }

      const data: PlaylistData = await response.json();

      if (!Array.isArray(data.tracks)) {
        throw new Error('The playlist data does not contain a valid track list.');
      }

      this.updatedAt = data.updatedAt || '';

      const groupedAlbums = new Map<string, SpotifyAlbum>();

      for (const track of data.tracks) {
        const albumId = this.getAlbumId(track);

        if (!albumId) {
          continue;
        }

        if (!groupedAlbums.has(albumId)) {
          groupedAlbums.set(albumId, {
            id: albumId,
            name: track.album || 'Unknown album',
            artist: track.artist || 'ADÉLA',
            artwork: track.artwork || '',
            url: track.albumUrl || `https://open.spotify.com/album/${albumId}`,
            totalStreams: 0,
            trackCount: 0,
            tracks: []
          });
        }

        const album = groupedAlbums.get(albumId)!;

        album.tracks.push(track);
        album.totalStreams += Number(track.playcount) || 0;
        album.trackCount = album.tracks.length;

        if (!album.artwork && track.artwork) {
          album.artwork = track.artwork;
        }
      }

      this.albums = Array.from(groupedAlbums.values())
        .sort((a, b) => b.totalStreams - a.totalStreams);

    } catch (err) {
      console.error('Album loading error:', err);

      this.error = err instanceof Error
        ? err.message
        : 'Something went wrong while loading the albums.';

    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  private getAlbumId(track: SpotifyTrack): string {
    const source = track.albumUri || track.albumUrl || '';

    if (!source) {
      return '';
    }

    const match = source.match(/(?:album\/|album:)([a-zA-Z0-9]+)/);

    return match ? match[1] : '';
  }

  get selectedAlbum(): SpotifyAlbum | undefined {
    return this.albums.find(album => album.id === this.selectedAlbumId);
  }

  get rankedTracks(): SpotifyTrack[] {
    if (!this.selectedAlbum) {
      return [];
    }

    return [...this.selectedAlbum.tracks]
      .sort((a, b) => b.playcount - a.playcount);
  }

  formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US').format(value || 0);
  }

  formatCompact(value: number): string {
    return new Intl.NumberFormat('en-US', {
      notation: 'compact',
      maximumFractionDigits: 2
    }).format(value || 0);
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

  getTrackRank(track: SpotifyTrack): number {
    return this.rankedTracks.findIndex(item => item.id === track.id) + 1;
  }

  getTotalStreams(): number {
    return this.albums.reduce(
      (total, album) => total + album.totalStreams,
      0
    );
  }

  getTotalTracks(): number {
    return this.albums.reduce(
      (total, album) => total + album.trackCount,
      0
    );
  }
}
