import { Routes } from '@angular/router';
import { TrackPage } from './track-page';
import { AlbumsPage } from './albums-page';

export const routes: Routes = [
  {
    path: 'tracks',
    component: TrackPage
  },
  {
    path: 'albums',
    component: AlbumsPage
  },
  {
    path: '**',
    redirectTo: ''
  }
];