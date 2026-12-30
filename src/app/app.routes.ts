import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./pages/home-page').then((m) => m.HomePage),
  },
  {
    path: 'add',
    loadComponent: () => import('./pages/add-picker-page').then((m) => m.AddPickerPage),
  },
  {
    path: 'add/:type',
    loadComponent: () => import('./pages/credit-editor-page').then((m) => m.CreditEditorPage),
  },
  {
    path: 'credits',
    loadComponent: () => import('./pages/all-credits-page').then((m) => m.AllCreditsPage),
  },
  {
    path: 'credits/:id',
    loadComponent: () => import('./pages/credit-detail-page').then((m) => m.CreditDetailPage),
  },
  {
    path: 'credits/:id/edit',
    loadComponent: () => import('./pages/credit-editor-page').then((m) => m.CreditEditorPage),
  },
  {
    path: 'cards/:id/transaction',
    loadComponent: () => import('./pages/card-transaction-page').then((m) => m.CardTransactionPage),
  },
  {
    path: 'transactions',
    loadComponent: () => import('./pages/transactions-page').then((m) => m.TransactionsPage),
  },
  {
    path: 'calendar',
    loadComponent: () => import('./pages/calendar-page').then((m) => m.CalendarPage),
  },
  {
    path: 'settings',
    loadComponent: () => import('./pages/settings-page').then((m) => m.SettingsPage),
  },
  {
    path: '**',
    redirectTo: '',
  },
];
