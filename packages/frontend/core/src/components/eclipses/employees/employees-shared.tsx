// EclipSes: small pieces shared by the "Funcionários" panel (photo, weekday
// chips, workspace members).
import { Avatar, Button, Input } from '@affine/component';
import {
  type Member,
  MemberSearchService,
} from '@affine/core/modules/permissions';
import { useLiveData, useService } from '@toeverything/infra';
import {
  type ChangeEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import * as styles from './employees-panel.css';
import { WEEKDAY_SHORT } from './model';

const PHOTO_SIZE = 256;

/** clears an optional field in the workspace DB (undefined is ignored) */
export const EMPTY = null as unknown as undefined;

/** Reads an image and crops it to a square PNG data URL (cover, centered) */
export async function toPhotoDataUrl(image: Blob): Promise<string> {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement('canvas');
  canvas.width = PHOTO_SIZE;
  canvas.height = PHOTO_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Canvas is not available');
  }
  const scale = Math.max(PHOTO_SIZE / bitmap.width, PHOTO_SIZE / bitmap.height);
  const width = bitmap.width * scale;
  const height = bitmap.height * scale;
  ctx.drawImage(
    bitmap,
    (PHOTO_SIZE - width) / 2,
    (PHOTO_SIZE - height) / 2,
    width,
    height
  );
  bitmap.close();
  return canvas.toDataURL('image/png');
}

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map(part => part[0]?.toUpperCase() ?? '')
    .join('') || '?';

export const EmployeePhoto = ({
  photo,
  name,
  className,
}: {
  photo?: string | null;
  name: string;
  className?: string;
}) =>
  photo ? (
    <img
      className={className ?? styles.photo}
      src={photo}
      alt={name}
      draggable={false}
    />
  ) : (
    <div className={className ?? styles.photo} aria-label={name}>
      {initials(name)}
    </div>
  );

/** Round photo that opens the file chooser; gives back a 256px data URL */
export const PhotoInput = ({
  photo,
  name,
  onChange,
  onFile,
}: {
  photo?: string | null;
  name: string;
  onChange: (photo: string | undefined) => void;
  /** the original file, e.g. to also keep it in "Arquivos" */
  onFile?: (file: File) => void;
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState(false);
  const pick = useCallback(() => inputRef.current?.click(), []);
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file) return;
      setError(false);
      toPhotoDataUrl(file)
        .then(url => {
          onChange(url);
          onFile?.(file);
        })
        .catch(err => {
          console.error(err);
          setError(true);
        });
    },
    [onChange, onFile]
  );
  return (
    <div className={styles.photoPicker}>
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        style={{ display: 'none' }}
        onChange={handleChange}
      />
      <button
        type="button"
        className={styles.photoButton}
        onClick={pick}
        title="Escolher foto"
      >
        <EmployeePhoto photo={photo} name={name || '?'} />
      </button>
      <div className={styles.field}>
        <div className={styles.row}>
          <Button onClick={pick}>
            {photo ? 'Trocar foto' : 'Escolher foto'}
          </Button>
          {photo ? (
            <Button variant="plain" onClick={() => onChange(undefined)}>
              Tirar foto
            </Button>
          ) : null}
        </div>
        <span className={styles.hint}>
          A imagem é recortada em quadrado e vira o ícone da página.
        </span>
        {error ? (
          <span className={styles.error}>Não deu para ler essa imagem.</span>
        ) : null}
      </div>
    </div>
  );
};

/** Dom … Sáb toggles; value is a list of 0–6 */
export const WeekdayChips = ({
  value,
  onChange,
  disabled,
}: {
  value: number[];
  onChange?: (value: number[]) => void;
  disabled?: boolean;
}) => (
  <div className={styles.chips}>
    {WEEKDAY_SHORT.map((label, day) => {
      const active = value.includes(day);
      return (
        <button
          key={label}
          type="button"
          className={styles.chip}
          data-active={active}
          disabled={disabled}
          onClick={() =>
            onChange?.(
              active
                ? value.filter(d => d !== day)
                : [...value, day].sort((a, b) => a - b)
            )
          }
        >
          {label}
        </button>
      );
    })}
  </div>
);

/** Every member of the workspace (loads all pages of the member search) */
export const useWorkspaceMembers = () => {
  const search = useService(MemberSearchService);
  const result = useLiveData(search.result$);
  const hasMore = useLiveData(search.hasMore$);
  const isLoading = useLiveData(search.isLoading$);
  useEffect(() => {
    search.search('');
  }, [search]);
  useEffect(() => {
    // small workspaces: keep loading until everyone is listed
    if (hasMore && !isLoading && result.length < 200) {
      search.loadMore();
    }
  }, [hasMore, isLoading, result.length, search]);
  const members = useMemo(() => {
    const seen = new Set<string>();
    return result.filter(m => {
      if (!m?.id || seen.has(m.id)) return false;
      seen.add(m.id);
      return true;
    });
  }, [result]);
  return { members, isLoading: isLoading || hasMore };
};

export const MemberLine = ({ member }: { member: Member }) => (
  <div className={styles.account}>
    <Avatar size={24} url={member.avatarUrl} name={member.name} />
    <div className={styles.accountText}>
      <span className={styles.ellipsis}>{member.name || member.email}</span>
      {member.name && member.email ? (
        <span className={styles.ellipsis} style={{ opacity: 0.65 }}>
          {member.email}
        </span>
      ) : null}
    </div>
  </div>
);

/** Picks one AFFiNE account among the workspace members (or none) */
export const MemberPicker = ({
  value,
  onChange,
}: {
  value?: string | null;
  onChange: (userId: string | undefined) => void;
}) => {
  const { members, isLoading } = useWorkspaceMembers();
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      m =>
        m.name?.toLowerCase().includes(q) || m.email?.toLowerCase().includes(q)
    );
  }, [members, query]);
  return (
    <div className={styles.field}>
      <Input
        value={query}
        onChange={setQuery}
        placeholder="Buscar por nome ou e-mail"
      />
      <div className={styles.memberList}>
        <button
          type="button"
          className={styles.memberItem}
          data-active={!value}
          onClick={() => onChange(undefined)}
        >
          <span className={styles.hint}>Sem conta (vincular depois)</span>
        </button>
        {filtered.map(member => (
          <button
            key={member.id}
            type="button"
            className={styles.memberItem}
            data-active={member.id === value}
            onClick={() => onChange(member.id)}
          >
            <MemberLine member={member} />
          </button>
        ))}
        {isLoading ? (
          <div className={styles.memberItem}>
            <span className={styles.hint}>Carregando membros…</span>
          </div>
        ) : null}
      </div>
    </div>
  );
};

/** Field that saves on blur / Enter (time and date: when picked) */
export const DraftInput = ({
  value,
  onCommit,
  className,
  placeholder,
  type = 'text',
}: {
  value: string;
  onCommit: (value: string) => void;
  className: string;
  placeholder?: string;
  type?: string;
}) => {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  return (
    <input
      className={className}
      type={type}
      value={draft}
      placeholder={placeholder}
      onChange={e => {
        const next = e.target.value;
        setDraft(next);
        // time/date pickers only report complete values: save right away
        if (type !== 'text' && next && next !== value) onCommit(next);
      }}
      onBlur={commit}
      onKeyDown={e => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') setDraft(value);
      }}
    />
  );
};
