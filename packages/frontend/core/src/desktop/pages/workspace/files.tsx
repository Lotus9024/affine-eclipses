import { FilesView } from '@affine/core/components/eclipses/files-view';
import { Header } from '@affine/core/components/pure/header';
import { FolderIcon } from '@blocksuite/icons/rc';

import {
  ViewBody,
  ViewHeader,
  ViewIcon,
  ViewTitle,
} from '../../../modules/workbench';
import * as styles from './files.css';

const FilesHeader = () => {
  return (
    <Header
      left={
        <div className={styles.title}>
          <FolderIcon className={styles.icon} />
          Arquivos
        </div>
      }
    />
  );
};

export const FilesPage = () => {
  return (
    <>
      <ViewTitle title="Arquivos" />
      <ViewIcon icon="attachment" />
      <ViewHeader>
        <FilesHeader />
      </ViewHeader>
      <ViewBody>
        <div className={styles.body}>
          <FilesView />
        </div>
      </ViewBody>
    </>
  );
};

export const Component = () => {
  return <FilesPage />;
};
