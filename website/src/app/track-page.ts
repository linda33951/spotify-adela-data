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

interface HistoricalDay {
  date: string;
  streams: number | null;
}

interface HistoricalTrack {
  trackId: string;
  trackName: string;
  dailyStreams: HistoricalDay[];
  allTimePeak?: number;
}

interface BiggestDay {
  date: string | null;
  streams: number;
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

  biggestDay: BiggestDay | null = null;
  biggestDayLoading = false;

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
    this.biggestDay = null;
    this.biggestDayLoading = true;
    this.cdr.markForCheck();

    try {
      const response = await fetch(
        new URL('data/playlist.json', document.baseURI)
      );

      if (!response.ok) {
        throw new Error('Could not load playlist data.');
      }

      const data: PlaylistData = await response.json();

      this.track = data.tracks.find(item => item.id === id);
      this.updatedAt = data.updatedAt;

      if (!this.track) {
        this.error = 'This track could not be found in the collected playlist.';
      } else {
        await this.loadBiggestDay(id);
      }

      console.log('Track loaded:', this.track?.name ?? 'Not found');

    } catch (error) {
      console.error('Track loading failed:', error);
      this.error = 'Unable to load track information.';
    } finally {
      this.loading = false;
      this.biggestDayLoading = false;
      this.cdr.markForCheck();
    }
  }

  async loadBiggestDay(trackId: string): Promise<void> {
    try {
      const response = await fetch(
        new URL('data/historical.json', document.baseURI)
      );

      if (!response.ok) {
        throw new Error('Could not load historical data.');
      }

      const historicalTracks: HistoricalTrack[] = await response.json();

      const historicalTrack = historicalTracks.find(
        item => item.trackId === trackId
      );

      if (!historicalTrack) {
        this.biggestDay = null;
        return;
      }

      const recordedDays = (historicalTrack.dailyStreams ?? [])
  .filter(
    day =>
      typeof day.streams === 'number' &&
      Number.isFinite(day.streams)
  )
  .sort((a, b) => b.streams! - a.streams!);

const historicalPeak = historicalTrack.allTimePeak ?? 0;
const recordedPeak = recordedDays[0];

if (recordedPeak && recordedPeak.streams! >= historicalPeak) {
  this.biggestDay = {
    streams: recordedPeak.streams!,
    date: recordedPeak.date
  };
} else if (historicalPeak > 0) {
  this.biggestDay = {
    streams: historicalPeak,
    date: null
  };
} else {
  this.biggestDay = null;
}

      console.log(
        'Biggest day for',
        historicalTrack.trackName,
        this.biggestDay
      );

    } catch (error) {
      console.error('Biggest day loading failed:', error);
      this.biggestDay = null;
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

  formatDayDate(value: string): string {
    if (!value) return 'Not available';

    const [year, month, day] = value.split('-').map(Number);

    return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }
}