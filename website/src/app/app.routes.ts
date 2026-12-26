
import { Routes } from '@angular/router';
import { TrackPage } from './track-page';
import { BiggestDays } from './biggest-days';

export const routes: Routes = [
  {
    path: 'track/:id',
    component: TrackPage
  },
  {
    path: 'biggest-days',
    component: BiggestDays
  },
  {
    path: '**',
    redirectTo: ''
  }
];
