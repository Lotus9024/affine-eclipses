import './setup';

import { Telemetry } from '@affine/core/components/telemetry';
import { syncEclipsesLayout } from '@affine/core/utils/eclipses-layout';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

import { App } from './app';

function mountApp() {
  // oxlint-disable-next-line typescript/no-non-null-assertion
  const root = document.getElementById('app')!;
  createRoot(root).render(
    <StrictMode>
      <Telemetry />
      <App />
    </StrictMode>
  );
}

try {
  // EclipSes: wide touch screens use the desktop layout, phones the mobile one
  if (syncEclipsesLayout('desktop')) mountApp();
} catch (err) {
  console.error('Failed to bootstrap app', err);
}
