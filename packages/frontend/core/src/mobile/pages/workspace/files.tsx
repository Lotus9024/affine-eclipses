import { useThemeColorV2 } from '@affine/component';
import { FilesView } from '@affine/core/components/eclipses/files-view';

import { Page } from '../../components/page';
import { AllDocsHeader } from '../../views';

export const Component = () => {
  useThemeColorV2('layer/background/mobile/primary');

  return (
    <Page header={<AllDocsHeader />} tab>
      <FilesView />
    </Page>
  );
};
