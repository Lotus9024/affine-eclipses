import { createIdentifier } from '@toeverything/infra';
import type { Observable } from 'rxjs';

/**
 * EclipSes: docs the current user cannot read (e.g. pages of another brand).
 * They are left out of the doc lists, so the sidebar, "All docs" and the
 * search do not show them.
 */
export interface HiddenDocsProvider {
  hiddenDocIds$: Observable<ReadonlySet<string>>;
}

export const HiddenDocsProvider =
  createIdentifier<HiddenDocsProvider>('HiddenDocsProvider');
