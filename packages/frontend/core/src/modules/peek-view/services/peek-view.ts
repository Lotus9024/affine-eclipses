import { OnEvent, Service } from '@toeverything/infra';

import { WorkbenchLocationChanged } from '../../workbench/services/workbench';
import { PeekViewEntity } from '../entities/peek-view';

// EclipSes: closeAll para não reabrir um peek de documento guardado quando a
// aba principal muda de lugar.
@OnEvent(WorkbenchLocationChanged, e => () => e.peekView.closeAll())
export class PeekViewService extends Service {
  public readonly peekView = this.framework.createEntity(PeekViewEntity);
}
