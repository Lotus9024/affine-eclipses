// EclipSes: "Arquivos" — the workspace media library (public links for embeds).
import {
  Button,
  IconButton,
  Menu,
  MenuItem,
  MenuSeparator,
  MenuSub,
  toast,
  useConfirmModal,
  usePromptModal,
} from '@affine/component';
import {
  CopyIcon,
  DeleteIcon,
  EditIcon,
  FolderIcon,
  MoreHorizontalIcon,
  MoveToIcon,
  OpenInNewIcon,
  UploadIcon,
} from '@blocksuite/icons/rc';
import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react';

import * as styles from './files-view.css';
import { type LibraryItem, useMediaLibrary } from './use-media-library';

const ALL = '__all__';
const NO_FOLDER = '';
const DEFAULT_FOLDER = 'Geral';
const BASE_FOLDERS = [
  'Geral',
  'EclipSeBuxx',
  'EclipSe MM',
  'EclipSe Pay',
  'EclipSe TradeS',
];

const formatSize = (size?: number) => {
  if (size === undefined || size === null) return '';
  if (size < 1024) return `${size} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = size / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(value < 10 ? 1 : 0).replace('.', ',')} ${units[unit]}`;
};

const extensionOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1) : 'arquivo';
};

const folderLabel = (folder: string) => folder || 'Sem pasta';

const copyText = async (text: string) => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // fallback for webviews without clipboard permission
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.append(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  }
};

const Preview = ({ item }: { item: LibraryItem }) => {
  const type = item.type ?? '';
  if (type.startsWith('image/')) {
    return <img src={item.url} alt={item.name} loading="lazy" />;
  }
  if (type.startsWith('video/')) {
    return <video src={item.url} muted playsInline preload="metadata" />;
  }
  return <span className={styles.extBadge}>{extensionOf(item.name)}</span>;
};

const FileCard = ({
  item,
  folders,
  onRename,
  onMove,
  onDelete,
}: {
  item: LibraryItem;
  folders: string[];
  onRename: (item: LibraryItem) => void;
  onMove: (item: LibraryItem, folder: string) => void;
  onDelete: (item: LibraryItem) => void;
}) => {
  const open = useCallback(() => {
    window.open(item.url, '_blank', 'noopener,noreferrer');
  }, [item.url]);

  const copy = useCallback(() => {
    copyText(item.url)
      .then(ok => toast(ok ? 'Link copiado' : 'Não foi possível copiar'))
      .catch(console.error);
  }, [item.url]);

  const current = item.folder ?? NO_FOLDER;

  return (
    <div className={styles.card}>
      <div className={styles.preview} onClick={open} title="Abrir">
        <Preview item={item} />
      </div>
      <div className={styles.info}>
        <div className={styles.name} title={item.name}>
          {item.name}
        </div>
        <div className={styles.meta}>
          {[formatSize(item.size), folderLabel(current)]
            .filter(Boolean)
            .join(' · ')}
        </div>
      </div>
      <div className={styles.actions}>
        <Button
          className={styles.copyButton}
          prefix={<CopyIcon />}
          onClick={copy}
        >
          Copiar link
        </Button>
        <Menu
          items={
            <>
              <MenuItem prefixIcon={<OpenInNewIcon />} onSelect={open}>
                Abrir
              </MenuItem>
              <MenuItem prefixIcon={<CopyIcon />} onSelect={copy}>
                Copiar link
              </MenuItem>
              <MenuItem
                prefixIcon={<EditIcon />}
                onSelect={() => onRename(item)}
              >
                Renomear
              </MenuItem>
              <MenuSub
                triggerOptions={{ prefixIcon: <MoveToIcon /> }}
                items={folders.map(folder => (
                  <MenuItem
                    key={folder || '__none__'}
                    prefixIcon={<FolderIcon />}
                    selected={folder === current}
                    disabled={folder === current}
                    onSelect={() => onMove(item, folder)}
                  >
                    {folderLabel(folder)}
                  </MenuItem>
                ))}
              >
                Mover
              </MenuSub>
              <MenuSeparator />
              <MenuItem
                type="danger"
                prefixIcon={<DeleteIcon />}
                onSelect={() => onDelete(item)}
              >
                Excluir
              </MenuItem>
            </>
          }
        >
          <IconButton
            size="20"
            icon={<MoreHorizontalIcon />}
            aria-label="Mais ações"
          />
        </Menu>
      </div>
    </div>
  );
};

const hasFiles = (e: DragEvent) =>
  Array.from(e.dataTransfer?.types ?? []).includes('Files');

export const FilesView = () => {
  const { items, add, update, remove } = useMediaLibrary();
  const { openPromptModal } = usePromptModal();
  const { openConfirmModal } = useConfirmModal();

  const [folder, setFolder] = useState<string>(ALL);
  const [query, setQuery] = useState('');
  const [uploading, setUploading] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragDepth = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of items) {
      const key = item.folder ?? NO_FOLDER;
      map.set(key, (map.get(key) ?? 0) + 1);
    }
    return map;
  }, [items]);

  const folders = useMemo(() => {
    const extra = [...counts.keys()]
      .filter(f => f !== NO_FOLDER && !BASE_FOLDERS.includes(f))
      .sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const list = [...BASE_FOLDERS, ...extra];
    if (counts.has(NO_FOLDER)) list.push(NO_FOLDER);
    return list;
  }, [counts]);

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('pt-BR');
    return items.filter(item => {
      if (folder !== ALL && (item.folder ?? NO_FOLDER) !== folder) return false;
      if (q && !item.name.toLocaleLowerCase('pt-BR').includes(q)) return false;
      return true;
    });
  }, [items, folder, query]);

  const targetFolder =
    folder === ALL || folder === NO_FOLDER ? DEFAULT_FOLDER : folder;

  const upload = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      setUploading(n => n + files.length);
      let done = 0;
      for (const file of files) {
        try {
          await add(file, targetFolder);
          done++;
        } catch (error) {
          console.error(error);
          toast(`Falha ao enviar ${file.name}`);
        } finally {
          setUploading(n => n - 1);
        }
      }
      if (done) {
        toast(
          done === 1
            ? `Arquivo enviado para ${targetFolder}`
            : `${done} arquivos enviados para ${targetFolder}`
        );
      }
    },
    [add, targetFolder]
  );

  const onInputChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const files = Array.from(e.target.files ?? []);
      e.target.value = '';
      upload(files).catch(console.error);
    },
    [upload]
  );

  const onDragEnter = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    dragDepth.current++;
    setDragging(true);
  }, []);
  const onDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);
  const onDragLeave = useCallback((e: DragEvent<HTMLDivElement>) => {
    if (!hasFiles(e)) return;
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }, []);
  const onDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      upload(Array.from(e.dataTransfer.files)).catch(console.error);
    },
    [upload]
  );

  const onRename = useCallback(
    (item: LibraryItem) => {
      openPromptModal({
        title: 'Renomear arquivo',
        label: 'Nome',
        defaultValue: item.name,
        confirmText: 'Salvar',
        cancelText: 'Cancelar',
        inputOptions: { placeholder: item.name },
        onConfirm: (name: string) => {
          const next = name.trim();
          if (next && next !== item.name) {
            update(item.id, { name: next });
            toast('Arquivo renomeado');
          }
        },
      });
    },
    [openPromptModal, update]
  );

  const onMove = useCallback(
    (item: LibraryItem, target: string) => {
      update(item.id, { folder: target });
      toast(`Movido para ${folderLabel(target)}`);
    },
    [update]
  );

  const onDelete = useCallback(
    (item: LibraryItem) => {
      openConfirmModal({
        title: 'Excluir arquivo?',
        description: `"${item.name}" sai da biblioteca e o link público para de funcionar. Embeds e mensagens que usam esse link perdem a imagem.`,
        cancelText: 'Cancelar',
        confirmText: 'Excluir',
        confirmButtonOptions: { variant: 'error' },
        onConfirm: () => {
          remove(item.id);
          toast('Arquivo excluído');
        },
      });
    },
    [openConfirmModal, remove]
  );

  const emptyTitle =
    items.length && query
      ? 'Nenhum arquivo com esse nome.'
      : `Nenhum arquivo em ${folder === ALL ? 'Arquivos' : folderLabel(folder)}.`;

  return (
    <div
      className={styles.root}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className={styles.toolbar}>
        <input
          className={styles.search}
          type="search"
          placeholder="Buscar por nome"
          value={query}
          onChange={e => setQuery(e.target.value)}
        />
        <Button
          variant="primary"
          prefix={<UploadIcon />}
          loading={uploading > 0}
          disabled={uploading > 0}
          onClick={() => inputRef.current?.click()}
        >
          {uploading > 0 ? 'Enviando…' : 'Enviar arquivos'}
        </Button>
        <input
          ref={inputRef}
          className={styles.hiddenInput}
          type="file"
          multiple
          onChange={onInputChange}
        />
      </div>

      <div className={styles.chips} role="tablist">
        <button
          type="button"
          role="tab"
          className={styles.chip}
          data-active={folder === ALL}
          onClick={() => setFolder(ALL)}
        >
          Todos <span className={styles.chipCount}>{items.length}</span>
        </button>
        {folders.map(f => (
          <button
            key={f || '__none__'}
            type="button"
            role="tab"
            className={styles.chip}
            data-active={folder === f}
            onClick={() => setFolder(f)}
          >
            {folderLabel(f)}{' '}
            <span className={styles.chipCount}>{counts.get(f) ?? 0}</span>
          </button>
        ))}
      </div>

      {visible.length ? (
        <div className={styles.grid}>
          {visible.map(item => (
            <FileCard
              key={item.id}
              item={item}
              folders={folders}
              onRename={onRename}
              onMove={onMove}
              onDelete={onDelete}
            />
          ))}
        </div>
      ) : (
        <div className={styles.empty}>
          {emptyTitle}
          <span>
            Toque em “Enviar arquivos” ou arraste arquivos para cá. Eles vão
            para a pasta {targetFolder}.
          </span>
        </div>
      )}

      {dragging ? (
        <div className={styles.dropOverlay}>
          Solte para enviar para {targetFolder}
        </div>
      ) : null}
    </div>
  );
};
