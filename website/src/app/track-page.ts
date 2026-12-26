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

interface BiggestTrack {
  trackName: string;
  streams: number;
}

interface BiggestData {
  updatedAt: string;
  tracks: Record<string, BiggestTrack>;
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
  this.biggestDayLoading = true;
  this.biggestDay = null;

  try {
    const [biggestResponse, historicalResponse] = await Promise.all([
      fetch(new URL('data/biggest.json', document.baseURI)),
      fetch(new URL('data/historical.json', document.baseURI))
    ]);

    if (!biggestResponse.ok) {
      throw new Error('Could not load biggest.json');
    }

    if (!historicalResponse.ok) {
      throw new Error('Could not load historical.json');
    }

    const biggestData: BiggestData = await biggestResponse.json();
    const historicalData: HistoricalTrack[] =
      await historicalResponse.json();

    const savedPeak = biggestData.tracks[trackId];

    const historicalTrack = historicalData.find(
      item => item.trackId === trackId
    );

    const recordedDays = (historicalTrack?.dailyStreams ?? [])
      .filter(day => typeof day.streams === 'number')
      .sort((a, b) => b.streams! - a.streams!);

    const latestHistoricalPeak = recordedDays[0];

    if (
      latestHistoricalPeak &&
      (!savedPeak || latestHistoricalPeak.streams! > savedPeak.streams)
    ) {
      this.biggestDay = {
        streams: latestHistoricalPeak.streams!,
        date: latestHistoricalPeak.date
      };
    } else if (savedPeak) {
      this.biggestDay = {
        streams: savedPeak.streams,
        date: null
      };
    }

    console.log(
      'Peak loaded:',
      historicalTrack?.trackName ?? savedPeak?.trackName,
      this.biggestDay
    );

  } catch (error) {
    console.error('Peak loading failed:', error);
    this.biggestDay = null;
  } finally {
    this.biggestDayLoading = false;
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