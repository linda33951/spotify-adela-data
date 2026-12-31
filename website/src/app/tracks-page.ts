
import {
  Component,
  OnInit,
  ChangeDetectorRef
} from '@angular/core';

import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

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

@Component({
  selector: 'app-tracks-page',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './tracks-page.html',
  styleUrl: './tracks-page.scss'
})
export class TracksPage implements OnInit {

  tracks: SpotifyTrack[] = [];

  loading = true;
  error = '';
  updatedAt = '';
  searchTerm = '';

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.loadTracks();
  }

  async loadTracks(): Promise<void> {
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

      this.tracks = [...data.tracks].sort(
        (a, b) => (Number(b.playcount) || 0) - (Number(a.playcount) || 0)
      );

    } catch (err) {
      console.error('Track collection loading error:', err);

      this.error = err instanceof Error
        ? err.message
        : 'Something went wrong while loading the tracks.';

    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  get filteredTracks(): SpotifyTrack[] {
    const query = this.searchTerm.trim().toLowerCase();

    if (!query) {
      return this.tracks;
    }

    return this.tracks.filter(track =>
      track.name.toLowerCase().includes(query) ||
      track.album.toLowerCase().includes(query) ||
      track.artist.toLowerCase().includes(query)
    );
  }

  get totalStreams(): number {
    return this.tracks.reduce(
      (total, track) => total + (Number(track.playcount) || 0),
      0
    );
  }

  get totalAlbums(): number {
    return new Set(
      this.tracks.map(track => track.albumUri || track.albumUrl || track.album)
    ).size;
  }

  formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US').format(Number(value) || 0);
  }

  formatCompact(value: number): string {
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

    return date.toLocaleDateString('en-US', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }
}
