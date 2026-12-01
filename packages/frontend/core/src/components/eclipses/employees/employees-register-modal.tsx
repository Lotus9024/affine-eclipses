// EclipSes: "Cadastrar funcionário" (also used to edit photo and name).
import { Button, Input, Modal, Switch } from '@affine/component';
import { useCallback, useEffect, useState } from 'react';

import * as styles from './employees-panel.css';
import { MemberPicker, PhotoInput } from './employees-shared';

export type EmployeeForm = {
  name: string;
  photo?: string;
  userId?: string;
  /** an AI employee (no time clock, goal or hours) */
  ai?: boolean;
  /** a person without time clock, shift, hours or goal */
  noClock?: boolean;
  /** no daily agenda */
  noAgenda?: boolean;
};

export const EmployeesRegisterModal = ({
  open,
  onOpenChange,
  title,
  submitText,
  initial,
  withAccount,
  onSubmit,
  onPhotoFile,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  submitText: string;
  initial?: EmployeeForm;
  /** show the AFFiNE account picker */
  withAccount?: boolean;
  onSubmit: (form: EmployeeForm) => void | Promise<void>;
  onPhotoFile?: (file: File) => void;
}) => {
  const [name, setName] = useState('');
  const [photo, setPhoto] = useState<string | undefined>();
  const [userId, setUserId] = useState<string | undefined>();
  const [ai, setAi] = useState(false);
  const [noClock, setNoClock] = useState(false);
  const [noAgenda, setNoAgenda] = useState(false);
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(initial?.name ?? '');
    setPhoto(initial?.photo);
    setUserId(initial?.userId);
    setAi(!!initial?.ai);
    setNoClock(!!initial?.noClock);
    setNoAgenda(!!initial?.noAgenda);
    setBusy(false);
    setFile(null);
  }, [open, initial]);

  const submit = useCallback(() => {
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    Promise.resolve(
      onSubmit({
        name: trimmed,
        photo,
        userId,
        ai,
        noClock: !ai && noClock,
        noAgenda,
      })
    )
      .then(() => {
        // the original image also goes to "Arquivos", only once saved
        if (file && photo) onPhotoFile?.(file);
        onOpenChange(false);
      })
      .catch(err => console.error(err))
      .finally(() => setBusy(false));
  }, [
    ai,
    noClock,
    noAgenda,
    busy,
    file,
    name,
    onOpenChange,
    onPhotoFile,
    onSubmit,
    photo,
    userId,
  ]);

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      width={480}
      contentOptions={{ style: { maxWidth: 'calc(100vw - 32px)' } }}
    >
      <div className={styles.modalBody}>
        <PhotoInput
          photo={photo}
          name={name}
          onChange={setPhoto}
          onFile={setFile}
        />
        <label className={styles.field}>
          <span className={styles.label}>Nome</span>
          <Input
            value={name}
            onChange={setName}
            onEnter={submit}
            placeholder="Nome do funcionário"
            autoFocus
          />
        </label>
        {withAccount ? (
          <div className={styles.field}>
            <span className={styles.label}>
              Conta do AFFiNE (opcional, pode vincular depois)
            </span>
            <MemberPicker value={userId} onChange={setUserId} />
          </div>
        ) : null}
        <div className={styles.field}>
          <div className={styles.switchRow}>
            <span className={styles.label}>Funcionário de IA</span>
            <Switch checked={ai} onChange={setAi} />
          </div>
          <span className={styles.hint}>
            Sem ponto, horas nem meta. Mantém a agenda e recebe pendências.
          </span>
        </div>
        {ai ? null : (
          <div className={styles.field}>
            <div className={styles.switchRow}>
              <span className={styles.label}>Sem ponto</span>
              <Switch checked={noClock} onChange={setNoClock} />
            </div>
            <span className={styles.hint}>
              Pessoa sem expediente: não bate ponto e não tem horas nem meta.
              Mantém a agenda e recebe pendências.
            </span>
          </div>
        )}
        <div className={styles.field}>
          <div className={styles.switchRow}>
            <span className={styles.label}>Sem agenda</span>
            <Switch checked={noAgenda} onChange={setNoAgenda} />
          </div>
          <span className={styles.hint}>
            Esconde a agenda do dia neste cadastro.
          </span>
        </div>
        <div className={styles.footer}>
          <Button onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button
            variant="primary"
            disabled={!name.trim()}
            loading={busy}
            onClick={submit}
          >
            {submitText}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
