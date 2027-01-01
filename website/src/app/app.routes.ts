
import { Routes } from '@angular/router';
import { TrackPage } from './track-page';
import { TracksPage } from './tracks-page';
import { AlbumsPage } from './albums-page';
import { ShareCard } from './share-card';
import { AudiencePage } from './audience-page';
import { ComparisonPage } from './comparison-page';
import { ChartCoveragePage } from './chart-coverage-page';
import { DailyRanking } from './daily-ranking';

export const routes: Routes = [
  {
    path: 'tracks',
    component: TracksPage
  },
  {
    path: 'track/:id',
    component: TrackPage
  },
  {
    path: 'share-card/:id',
    component: ShareCard
  },
  {
    path: 'albums/:id',
    component: AlbumsPage
  },
  {
    path: 'albums',
    component: AlbumsPage
  },
  {
    path: 'audience',
    component: AudiencePage
  },
  {
    path: 'comparison',
    component: ComparisonPage
  },
  { 
    path: 'daily-ranking', 
    component: DailyRanking 
  },
  {
    path: 'charts',
    component: ChartCoveragePage
  },
  {
    path: '**',
    redirectTo: ''
  }
];
