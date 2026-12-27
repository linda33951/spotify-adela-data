
import { Routes } from '@angular/router';
import { TrackPage } from './track-page';


export const routes: Routes = [
  {
    path: 'track/:id',
    component: TrackPage
  },
  {
    path: '**',
    redirectTo: ''
  }
];
