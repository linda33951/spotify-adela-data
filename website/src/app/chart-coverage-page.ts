
import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { geoNaturalEarth1, geoPath } from 'd3-geo';
import { feature } from 'topojson-client';

interface PlaylistTrack {
  id: string;
  name: string;
  artist: string;
  album: string;
  artwork: string;
  playcount: number;
}

interface PlaylistData {
  tracks: PlaylistTrack[];
}

interface CountryFilter {
  code: string;
  readableName: string;
}

interface ChartTrack {
  id: string;
  name: string;
  artwork: string;
  rank: number;
  previousRank: number;
  peakRank: number;
  appearances: number;
  streams: number;
}

interface CountryResult {
  country: string;
  code: string;
  status: 'success' | 'failed' | 'unavailable';
  tracks: ChartTrack[];
  error?: string;
}

interface Snapshot {
  date: string;
  countries: Record<string, CountryResult>;
}

interface CoverageData {
  artistId: string;
  updatedAt: string;
  countriesAvailable: CountryFilter[];
  snapshots: Snapshot[];
}

interface CountryShape {
  name: string;
  path: string;
  code: string;
  rank: number | null;
  fill: string;
  trackCount: number;
}

type CountryHistoryStatus = 'new' | 'returning' | 'same';

@Component({
  selector: 'app-chart-coverage-page',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './chart-coverage-page.html',
  styleUrl: './chart-coverage-page.scss'
})
export class ChartCoveragePage implements OnInit {
  tracks: PlaylistTrack[] = [];
  coverage?: CoverageData;

  loading = true;
  error = '';

  selectedDate = '';
  selectedTrackId = 'all';
  selectedCountryCode = '';

  mapCountries: CountryShape[] = [];

  private readonly mapAliases: Record<string, string> = {
    'USA': 'United States of America',
    'United States': 'United States of America',
    'UK': 'United Kingdom',
    'Czech Republic': 'Czechia',
    'UAE': 'United Arab Emirates',
    'South Korea': 'South Korea',
    'Vietnam': 'Vietnam',
    'Taiwan': 'Taiwan',
    'Hong Kong': 'Hong Kong'
  };

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.loadData();
  }

  private getDataUrl(filename: string): URL {
    const url = new URL(`data/${filename}`, document.baseURI);
    url.searchParams.set('_cache', Date.now().toString());
    return url;
  }

  async loadData(): Promise<void> {
    this.loading = true;
    this.error = '';

    try {
      const [coverageResponse, playlistResponse, mapResponse] =
        await Promise.all([
          fetch(this.getDataUrl('chart-coverage.json'), {
            cache: 'no-store'
          }),
          fetch(this.getDataUrl('playlist.json'), {
            cache: 'no-store'
          }),
          fetch(this.getDataUrl('world-countries.json'), {
            cache: 'no-store'
          })
        ]);

      if (!coverageResponse.ok) {
        throw new Error('Could not load chart coverage data.');
      }

      if (!playlistResponse.ok) {
        throw new Error('Could not load playlist data.');
      }

      if (!mapResponse.ok) {
        throw new Error('Could not load the world map.');
      }

      this.coverage = await coverageResponse.json();

      const playlist: PlaylistData = await playlistResponse.json();
      this.tracks = [...playlist.tracks].sort(
        (a, b) => b.playcount - a.playcount
      );

      const topology: any = await mapResponse.json();

      const collection: any = feature(
        topology,
        topology.objects.countries
      );

      const projection = geoNaturalEarth1()
        .fitSize([960, 500], collection);

      const pathGenerator = geoPath(projection);

      this.mapCountries = collection.features.map((country: any) => ({
        name: country.properties?.name ?? 'Unknown',
        path: pathGenerator(country) ?? '',
        code: '',
        rank: null,
        fill: this.getRankColor(null),
        trackCount: 0
      }));

      const dates = this.snapshots;

      if (dates.length > 0) {
        this.selectedDate = dates[dates.length - 1].date;
      }

      this.updateMap();

    } catch (error) {
      console.error('Chart coverage loading failed:', error);

      this.error =
        error instanceof Error
          ? error.message
          : 'Unable to load chart coverage data.';

    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }

  get snapshots(): Snapshot[] {
    return [...(this.coverage?.snapshots ?? [])].sort(
      (a, b) => a.date.localeCompare(b.date)
    );
  }

  get currentSnapshot(): Snapshot | undefined {
    return this.snapshots.find(
      snapshot => snapshot.date === this.selectedDate
    );
  }

  get countryResults(): CountryResult[] {
    if (!this.currentSnapshot) return [];

    return Object.values(this.currentSnapshot.countries);
  }

  get successfulCountries(): CountryResult[] {
    return this.countryResults.filter(
      country => country.status === 'success'
    );
  }

  get countriesWithEntries(): CountryResult[] {
    return this.successfulCountries.filter(
      country => this.getVisibleTracks(country).length > 0
    );
  }

  get totalChartEntries(): number {
    return this.countriesWithEntries.reduce(
      (total, country) => total + this.getVisibleTracks(country).length,
      0
    );
  }

  get bestPosition(): number | null {
    const positions = this.countriesWithEntries.flatMap(country =>
      this.getVisibleTracks(country).map(track => track.rank)
    );

    return positions.length > 0 ? Math.min(...positions) : null;
  }

  get selectedCountry(): CountryResult | undefined {
    return this.countryResults.find(
      country => country.code === this.selectedCountryCode
    );
  }

  get selectedCountryTracks(): ChartTrack[] {
    if (!this.selectedCountry) return [];
    return this.getVisibleTracks(this.selectedCountry);
  }

  get selectedTrackName(): string {
    if (this.selectedTrackId === 'all') {
      return 'All ADÉLA tracks';
    }

    return this.tracks.find(
      track => track.id === this.selectedTrackId
    )?.name ?? 'Selected track';
  }

  get countryRows(): CountryResult[] {
    return [...this.countriesWithEntries].sort((a, b) => {
      const rankA = Math.min(
        ...this.getVisibleTracks(a).map(track => track.rank)
      );

      const rankB = Math.min(
        ...this.getVisibleTracks(b).map(track => track.rank)
      );

      return rankA - rankB;
    });
  }

  getVisibleTracks(country: CountryResult): ChartTrack[] {
    if (this.selectedTrackId === 'all') {
      return [...country.tracks].sort((a, b) => a.rank - b.rank);
    }

    return country.tracks
      .filter(track => track.id === this.selectedTrackId)
      .sort((a, b) => a.rank - b.rank);
  }

  getCountryBestRank(country: CountryResult): number | null {
    const tracks = this.getVisibleTracks(country);

    if (tracks.length === 0) return null;

    return Math.min(...tracks.map(track => track.rank));
  }

  getCountryTrackCount(country: CountryResult): number {
    return this.getVisibleTracks(country).length;
  }

  /**
   * Determines the country's chart history status.
   *
   * NEW:
   * No earlier successful snapshot in the saved history
   * contained an ADÉLA track for this country.
   *
   * RE:
   * The country charted previously, but its most recent
   * successful snapshot before the selected date had no
   * ADÉLA tracks.
   *
   * SAME:
   * The most recent successful snapshot before the selected
   * date also contained at least one ADÉLA track.
   *
   * Failed and unavailable snapshots are ignored.
   */
  getCountryHistoryStatus(
    country: CountryResult
  ): CountryHistoryStatus {
    let hasChartedBefore = false;
    let previousSuccessfulHadEntries: boolean | null = null;

    for (const snapshot of this.snapshots) {
      if (snapshot.date >= this.selectedDate) {
        break;
      }

      const previousCountry = snapshot.countries?.[country.code];

      // Failed or unavailable collections cannot establish absence.
      if (!previousCountry || previousCountry.status !== 'success') {
        continue;
      }

      const hadEntries = (previousCountry.tracks?.length ?? 0) > 0;

      previousSuccessfulHadEntries = hadEntries;

      if (hadEntries) {
        hasChartedBefore = true;
      }
    }

    if (previousSuccessfulHadEntries === true) {
      return 'same';
    }

    if (hasChartedBefore) {
      return 'returning';
    }

    return 'new';
  }

  getCountryHistoryLabel(country: CountryResult): string {
    const status = this.getCountryHistoryStatus(country);

    if (status === 'same') {
      return '= — Charted in the previous successful snapshot';
    }

    if (status === 'returning') {
      return 'RE — Returned after a previous absence';
    }

    return 'NEW — First appearance in saved chart history';
  }

  getRankColor(rank: number | null): string {
    if (rank === null) return '#eee9e8';
    if (rank === 1) return '#8c426a';
    if (rank <= 10) return '#b45f86';
    if (rank <= 50) return '#d58ba9';
    if (rank <= 100) return '#e7b6c9';
    return '#f1d9e2';
  }

  getRankLabel(rank: number | null): string {
    if (rank === null) return 'No entry';
    return `#${rank}`;
  }

  private normalizeName(name: string): string {
    return name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]/g, '');
  }

  private getExpectedWorldName(countryName: string): string {
    return this.mapAliases[countryName] ?? countryName;
  }

  private findCountryResult(worldName: string): CountryResult | undefined {
    const target = this.normalizeName(worldName);

    return this.countryResults.find(country => {
      const expectedName = this.getExpectedWorldName(country.country);

      return (
        this.normalizeName(expectedName) === target ||
        this.normalizeName(country.country) === target
      );
    });
  }

  private updateMap(): void {
    this.mapCountries = this.mapCountries.map(shape => {
      const result = this.findCountryResult(shape.name);

      if (!result) {
        return {
          ...shape,
          code: '',
          rank: null,
          fill: this.getRankColor(null),
          trackCount: 0
        };
      }

      const rank = this.getCountryBestRank(result);

      return {
        ...shape,
        code: result.code,
        rank,
        fill: this.getRankColor(rank),
        trackCount: this.getCountryTrackCount(result)
      };
    });

    if (
      this.selectedCountryCode &&
      !this.countryResults.some(
        country => country.code === this.selectedCountryCode
      )
    ) {
      this.selectedCountryCode = '';
    }

    if (!this.selectedCountryCode && this.countryRows.length > 0) {
      this.selectedCountryCode = this.countryRows[0].code;
    }

    this.cdr.markForCheck();
  }

  onDateChange(): void {
    this.selectedCountryCode = '';
    this.updateMap();
  }

  onTrackChange(): void {
    this.selectedCountryCode = '';
    this.updateMap();
  }

  selectCountry(code: string): void {
    if (!code) return;

    const country = this.countryResults.find(
      result => result.code === code
    );

    if (!country) return;

    this.selectedCountryCode = code;
    this.cdr.markForCheck();
  }

  formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US').format(value);
  }

  formatDate(value: string): string {
    if (!value) return 'Date unavailable';

    const [year, month, day] = value.split('-').map(Number);

    return new Date(year, month - 1, day).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }

  get selectedDateLabel(): string {
    return this.formatDate(this.selectedDate);
  }

  get availableCountryCount(): number {
    return this.successfulCountries.length;
  }

  get unavailableCountryCount(): number {
    return this.countryResults.filter(
      country => country.status === 'unavailable'
    ).length;
  }

  get countriesWithChartEntriesCount(): number {
    return this.countriesWithEntries.length;
  }
}
