
import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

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
  tracks: SpotifyTrack[];
  updatedAt: string;
}

@Component({
  selector: 'app-track-page',
  standalone: true,
  imports: [RouterLink],
  templateUrl: './track-page.html',
  styleUrl: './track-page.scss'
})
export class TrackPage implements OnInit {
  track?: SpotifyTrack;
  loading = true;
  error = '';
  updatedAt = '';

  constructor(
    private route: ActivatedRoute,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.route.paramMap.subscribe(params => {
      const id = params.get('id');

      if (!id) {
        this.error = 'No track was specified.';
        this.loading = false;
        this.cdr.markForCheck();
        return;
      }

      this.loadTrack(id);
    });
  }

  async loadTrack(id: string): Promise<void> {
    this.loading = true;
    this.error = '';
    this.track = undefined;
    this.cdr.markForCheck();

    try {
      const response = await fetch(new URL('data/playlist.json', document.baseURI));

      if (!response.ok) {
        throw new Error('Could not load playlist data.');
      }

      const data: PlaylistData = await response.json();

      this.track = data.tracks.find(item => item.id === id);
      this.updatedAt = data.updatedAt;

      if (!this.track) {
        this.error = 'This track could not be found in the collected playlist.';
      }

      console.log('Track loaded:', this.track?.name ?? 'Not found');

    } catch (error) {
      console.error('Track loading failed:', error);
      this.error = 'Unable to load track information.';
    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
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
}
