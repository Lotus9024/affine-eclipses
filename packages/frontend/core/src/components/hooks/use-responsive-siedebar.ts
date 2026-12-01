import { observeResize } from '@affine/component';
import { AppSidebarService } from '@affine/core/modules/app-sidebar';
import { WorkbenchService } from '@affine/core/modules/workbench';
import { sidebarDrawerBelow } from '@affine/core/utils/eclipses-layout';
import { useService } from '@toeverything/infra';
import { useCallback, useEffect, useRef } from 'react';

let OBSERVED = false;

export const useResponsiveSidebar = (
  hideThreshold = 540,
  floatThreshold = 768
) => {
  const previousWidthRef = useRef<number | null>(null);

  const appSidebarService = useService(AppSidebarService);
  const workbenchService = useService(WorkbenchService);

  const handleHideSidebar = useCallback(() => {
    appSidebarService.sidebar.setOpen(false);
    workbenchService.workbench.setSidebarOpen(false);
  }, [appSidebarService, workbenchService]);

  const handleFloatSidebar = useCallback(
    (float: boolean) => {
      appSidebarService.sidebar.setSmallScreenMode(float);
      // entering drawer mode: start closed, the drawer must not cover the page
      if (float) appSidebarService.sidebar.setOpen(false);
    },
    [appSidebarService.sidebar]
  );

  useEffect(() => {
    if (OBSERVED) {
      console.warn(
        `"${useResponsiveSidebar.name}" already observed, do not call it multiple times`
      );
      return;
    }

    OBSERVED = true;
    // EclipSes: touch screens use a wider breakpoint (see eclipses-layout)
    const threshold = Math.max(floatThreshold, sidebarDrawerBelow());
    // EclipSes: the first size counts too (the app may open narrow). The
    // observer below may not report it: body can be observed already.
    if (!BUILD_CONFIG.isMobileEdition && previousWidthRef.current === null) {
      const width = document.body.clientWidth;
      previousWidthRef.current = width;
      if (!BUILD_CONFIG.isElectron && width < threshold) {
        handleFloatSidebar(true);
      }
    }
    const unobserve = observeResize(document.body, entry => {
      if (BUILD_CONFIG.isMobileEdition) {
        return;
      }

      const width = entry.contentRect.width;
      const previousWidth = previousWidthRef.current;

      if (previousWidth === null) {
        previousWidthRef.current = width;
        return;
      }

      // should hide sidebar
      if (width <= hideThreshold && previousWidth > hideThreshold) {
        handleHideSidebar();
      }

      if (!BUILD_CONFIG.isElectron) {
        if (width >= threshold && previousWidth < threshold) {
          handleFloatSidebar(false);
        }
        if (width < threshold && previousWidth >= threshold) {
          handleFloatSidebar(true);
        }
      }

      previousWidthRef.current = width;
    });

    return () => {
      OBSERVED = false;
      unobserve();
    };
  }, [floatThreshold, handleFloatSidebar, handleHideSidebar, hideThreshold]);
};
