// EclipSes: on phones, foldables and tablets (Fold opened gets the desktop
// app) AFFiNE's right sidebar eats half of the screen, so it stays hidden
// unless turned on in Settings > Editor.
import { EditorSettingService } from '@affine/core/modules/editor-setting';
import { isPhoneDevice } from '@affine/core/utils/eclipses-layout';
import { useLiveData, useService } from '@toeverything/infra';

const touchDevice = isPhoneDevice();

export function useRightSidebarHidden(): boolean {
  const editorSetting = useService(EditorSettingService).editorSetting;
  const enabled = useLiveData(
    editorSetting.settings$.selector(s => s.rightSidebarOnTouch)
  );
  return touchDevice && !enabled;
}
