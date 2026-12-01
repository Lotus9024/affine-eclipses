// EclipSes: contabilidade geral (resumo das empresas, transações e emissão de NFS-e).
// Ver docs/eclipses/contabilidade-geral.md.
import './config';

import { Module, OnModuleInit } from '@nestjs/common';

import { PermissionModule } from '../../core/permission';
import { EclipsesAccountingController } from './controller';
import { EclipsesAccountingRuntime } from './runtime';
import { EclipsesAccountingService } from './service';
import { EclipsesAccountingStore } from './store';
import { EclipsesAccountingWorker } from './worker';

@Module({
  imports: [PermissionModule],
  providers: [
    EclipsesAccountingRuntime,
    EclipsesAccountingStore,
    EclipsesAccountingWorker,
    EclipsesAccountingService,
  ],
  controllers: [EclipsesAccountingController],
})
export class EclipsesAccountingModule implements OnModuleInit {
  constructor(
    private readonly runtime: EclipsesAccountingRuntime,
    private readonly store: EclipsesAccountingStore
  ) {}

  async onModuleInit() {
    // tabelas só quando a contabilidade está ligada neste servidor
    // (erro de banco não derruba o servidor: as rotas tentam de novo)
    if (this.runtime.workspaceId)
      await this.store.ensureSchema().catch(() => undefined);
  }
}
