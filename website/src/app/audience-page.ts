
import { Component, OnInit, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';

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
  selector: 'app-audience-page',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './audience-page.html',
  styleUrl: './audience-page.scss'
})
export class AudiencePage implements OnInit {

  audience?: AudienceData;

  monthlyListenersChange: number | null = null;
  followersChange: number | null = null;

  loading = true;
  error = '';

  constructor(private cdr: ChangeDetectorRef) {}

  ngOnInit(): void {
    this.loadAudience();
  }

  private getDataUrl(filename: string): URL {
    const url = new URL(`data/${filename}`, document.baseURI);
    url.searchParams.set('_cache', Date.now().toString());
    return url;
  }

  async loadAudience(): Promise<void> {
    this.loading = true;
    this.error = '';

    try {
      const response = await fetch(
        this.getDataUrl('audience.json'),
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

      await this.loadAudienceHistory();

    } catch (error) {
      console.error('Audience loading failed:', error);
      this.error = 'Audience statistics are currently unavailable.';
    } finally {
      this.loading = false;
      this.cdr.markForCheck();
    }
  }

  private async loadAudienceHistory(): Promise<void> {
    try {
      const response = await fetch(
        this.getDataUrl('audience-history.json'),
        { cache: 'no-store' }
      );

      if (!response.ok) {
        throw new Error('Could not load audience history.');
      }

      const history: AudienceHistory = await response.json();

      const records = [...(history.records ?? [])].sort(
        (a, b) => a.date.localeCompare(b.date)
      );

      if (records.length === 0) {
        return;
      }

      const latest = records[records.length - 1];

      this.monthlyListenersChange = latest.monthlyListenersChange;
      this.followersChange = latest.followersChange;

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

  formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US').format(value);
  }

  formatCompact(value: number): string {
    return new Intl.NumberFormat('en-US', {
      notation: 'compact',
      maximumFractionDigits: 2
    }).format(value);
  }

  formatChange(value: number | null): string {
    if (value === null || value === undefined) {
      return 'Daily change unavailable';
    }

    const sign = value > 0 ? '+' : '';

    return `${sign}${this.formatNumber(value)} since previous recorded day`;
  }

  formatDate(value: string): string {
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

  formatUpdatedAt(value: string): string {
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
}
