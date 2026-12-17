// EclipSes: Notion-style "Comentários" under the content of a pendência
// ticket page or an employee's own page. Uses the doc's page comments (the
// same ones shown in the right sidebar) through its own DocCommentEntity, so
// drafts here never open or clash with the sidebar.
import {
  Avatar,
  IconButton,
  Menu,
  MenuItem,
  toast,
  useConfirmModal,
} from '@affine/component';
import { useGuard } from '@affine/core/components/guard';
import { useAsyncCallback } from '@affine/core/components/hooks/affine-async-hooks';
import { AuthService } from '@affine/core/modules/cloud';
import { DocCommentEntity } from '@affine/core/modules/comment/entities/doc-comment';
import { DocCommentManagerService } from '@affine/core/modules/comment/services/doc-comment-manager';
import type {
  DocComment,
  DocCommentReply,
} from '@affine/core/modules/comment/types';
import { i18nTime } from '@affine/i18n';
import type { BlockSnapshot, DocSnapshot } from '@blocksuite/affine/store';
import {
  CopyIcon,
  DeleteIcon,
  DoneIcon,
  MoreHorizontalIcon,
} from '@blocksuite/icons/rc';
import { useLiveData, useService } from '@toeverything/infra';
import { useEffect, useMemo, useState } from 'react';

import { CommentEditor } from '../../comment/comment-editor';
import { usePageKind } from '../employees/use-employees';
import * as styles from './page-comments.css';

/** page kinds that get the comments section */
const KINDS_WITH_COMMENTS = new Set(['pendencia', 'employee']);

const useOwnCommentEntity = (docId: string) => {
  const manager = useService(DocCommentManagerService);
  const [entity, setEntity] = useState<DocCommentEntity | null>(null);
  useEffect(() => {
    const created = manager.framework.createEntity(DocCommentEntity, {
      docId,
      std: null,
    });
    created.start();
    setEntity(created);
    return () => {
      setEntity(null);
      created.dispose();
    };
  }, [manager, docId]);
  return entity;
};

const formatTime = (time: number) =>
  i18nTime(time, { absolute: { accuracy: 'minute' } });

// EclipSes: texto puro de um comentário, a partir do snapshot (cada bloco com
// texto vira uma linha)
const snapshotToPlainText = (snapshot: DocSnapshot | undefined) => {
  if (!snapshot) return '';
  const lines: string[] = [];
  const walk = (block: BlockSnapshot) => {
    const text = block.props?.text as
      | { delta?: { insert?: unknown }[] }
      | undefined;
    if (text && Array.isArray(text.delta)) {
      lines.push(
        text.delta
          .map(op => (typeof op.insert === 'string' ? op.insert : ''))
          .join('')
      );
    }
    block.children?.forEach(walk);
  };
  walk(snapshot.blocks);
  return lines.join('\n').trim();
};

const Entry = ({
  entity,
  item,
  isReply,
  resolved,
  onReply,
  onResolve,
}: {
  entity: DocCommentEntity;
  item: DocComment | DocCommentReply;
  isReply?: boolean;
  resolved?: boolean;
  onReply?: () => void;
  onResolve?: () => void;
}) => {
  const docId = entity.props.docId;
  const account = useLiveData(useService(AuthService).session.account$);
  const canCreate = useGuard('Doc_Comments_Create', docId);
  const canDeleteOthers = useGuard('Doc_Comments_Delete', docId);
  const canResolve = useGuard('Doc_Comments_Resolve', docId);
  const { openConfirmModal } = useConfirmModal();
  const [menuOpen, setMenuOpen] = useState(false);

  const mine = !!account && account.id === item.user.id;
  const canDelete = (mine && canCreate) || (!mine && canDeleteOthers);

  const handleDelete = () => {
    openConfirmModal({
      title: isReply ? 'Excluir resposta?' : 'Excluir comentário?',
      description: isReply
        ? 'A resposta será excluída para todos.'
        : 'O comentário e as respostas serão excluídos para todos.',
      confirmText: 'Excluir',
      cancelText: 'Cancelar',
      confirmButtonOptions: { variant: 'error' },
      onConfirm: async () => {
        if (isReply) await entity.deleteReply(item.id);
        else await entity.deleteComment(item.id);
      },
    });
  };

  // EclipSes: "Copiar texto" no menu "…" de cada comentário
  const handleCopy = () => {
    const text = snapshotToPlainText(item.content?.snapshot);
    if (!text) {
      toast('Comentário sem texto para copiar');
      return;
    }
    navigator.clipboard
      .writeText(text)
      .then(() => toast('Texto copiado'))
      .catch(err => {
        console.error(err);
        toast('Não foi possível copiar o texto');
      });
  };

  if (!item.content) return null;
  const preview = !isReply ? item.content.preview : undefined;

  return (
    <div className={isReply ? `${styles.item} ${styles.reply}` : styles.item}>
      <div className={styles.meta}>
        <Avatar
          url={item.user.avatarUrl ?? null}
          name={item.user.name}
          size={24}
        />
        <span className={styles.name}>{item.user.name}</span>
        <span className={styles.time}>{formatTime(item.createdAt)}</span>
        {!isReply && resolved ? (
          <span className={styles.resolvedTag}>Resolvido</span>
        ) : null}
        <div className={styles.actions} data-open={menuOpen}>
          {onReply && canCreate && !resolved ? (
            <button
              type="button"
              className={styles.textAction}
              onClick={onReply}
            >
              Responder
            </button>
          ) : null}
          {!isReply && onResolve && canResolve ? (
            resolved ? (
              <button
                type="button"
                className={styles.textAction}
                onClick={onResolve}
              >
                Reabrir
              </button>
            ) : (
              <IconButton
                size="16"
                icon={<DoneIcon />}
                tooltip="Resolver"
                onClick={onResolve}
              />
            )
          ) : null}
          <Menu
            rootOptions={{ open: menuOpen, onOpenChange: setMenuOpen }}
            items={
              <>
                <MenuItem prefixIcon={<CopyIcon />} onClick={handleCopy}>
                  Copiar texto
                </MenuItem>
                {canDelete ? (
                  <MenuItem
                    type="danger"
                    prefixIcon={<DeleteIcon />}
                    onClick={handleDelete}
                  >
                    Excluir
                  </MenuItem>
                ) : null}
              </>
            }
          >
            <IconButton size="16" icon={<MoreHorizontalIcon />} />
          </Menu>
        </div>
      </div>
      {preview ? <div className={styles.quote}>{preview}</div> : null}
      <div className={styles.body}>
        <CommentEditor
          readonly
          defaultSnapshot={item.content.snapshot}
          attachments={item.content.attachments}
        />
      </div>
    </div>
  );
};

const Thread = ({
  entity,
  comment,
}: {
  entity: DocCommentEntity;
  comment: DocComment;
}) => {
  const pendingReply = useLiveData(entity.pendingReply$);
  const replying = pendingReply?.commentId === comment.id;
  const replies = useMemo(
    () => (comment.replies ?? []).toSorted((a, b) => a.createdAt - b.createdAt),
    [comment.replies]
  );

  const startReply = useAsyncCallback(async () => {
    entity.dismissDraftReply();
    await entity.addReply(comment.id);
  }, [entity, comment.id]);

  const resolve = useAsyncCallback(async () => {
    await entity.resolveComment(comment.id, !comment.resolved);
  }, [entity, comment.id, comment.resolved]);

  return (
    <div className={styles.thread} data-resolved={comment.resolved}>
      <Entry
        entity={entity}
        item={comment}
        resolved={comment.resolved}
        onReply={startReply}
        onResolve={resolve}
      />
      {replies.map(reply => (
        <Entry
          key={reply.id}
          entity={entity}
          item={reply}
          isReply
          resolved={comment.resolved}
        />
      ))}
      {replying && pendingReply && !comment.resolved ? (
        <DraftInput entity={entity} kind="reply" />
      ) : null}
    </div>
  );
};

/** The editor of a new comment ('comment') or of the open reply ('reply') */
const DraftInput = ({
  entity,
  kind,
}: {
  entity: DocCommentEntity;
  kind: 'comment' | 'reply';
}) => {
  const account = useLiveData(useService(AuthService).session.account$);
  const pendingComment = useLiveData(entity.pendingComment$);
  const pendingReply = useLiveData(entity.pendingReply$);
  const draft = kind === 'comment' ? pendingComment : pendingReply;
  const [busy, setBusy] = useState(false);

  const commit = useAsyncCallback(async () => {
    if (!draft) return;
    setBusy(true);
    try {
      if (kind === 'comment') {
        // the list then opens a fresh, empty editor for the next one
        await entity.commitComment(draft.id);
      } else {
        await entity.commitReply(draft.id);
      }
    } finally {
      setBusy(false);
    }
  }, [entity, draft, kind]);

  const cancel = () => {
    if (kind === 'reply') entity.dismissDraftReply();
  };

  if (!draft || !account) return null;
  return (
    <div
      className={
        kind === 'reply' ? `${styles.input} ${styles.replyInput}` : styles.input
      }
    >
      <Avatar url={account.avatar ?? null} name={account.label} size={24} />
      <div className={styles.inputEditor}>
        <CommentEditor
          key={draft.id}
          doc={draft.doc}
          autoFocus={kind === 'reply'}
          onCommit={busy ? undefined : commit}
          onCancel={cancel}
          attachments={draft.attachments}
          onAttachmentsChange={attachments =>
            kind === 'comment'
              ? entity.updatePendingComment(draft.id, { attachments })
              : entity.updatePendingReply(draft.id, { attachments })
          }
          uploadCommentAttachment={(id, file) =>
            entity.uploadCommentAttachment(id, file, draft)
          }
        />
      </div>
    </div>
  );
};

const CommentsSection = ({ docId }: { docId: string }) => {
  const entity = useOwnCommentEntity(docId);
  if (!entity) return null;
  return <CommentsList entity={entity} />;
};

const CommentsList = ({ entity }: { entity: DocCommentEntity }) => {
  const docId = entity.props.docId;
  const comments = useLiveData(entity.comments$);
  const loading = useLiveData(entity.loading$);
  const pendingComment = useLiveData(entity.pendingComment$);
  const canCreate = useGuard('Doc_Comments_Create', docId);
  const [showResolved, setShowResolved] = useState(false);

  // keep an empty editor ready for a new comment
  useEffect(() => {
    if (canCreate && !pendingComment) {
      entity.addComment().catch(console.error);
    }
  }, [entity, canCreate, pendingComment]);

  const sorted = useMemo(
    () => comments.toSorted((a, b) => a.createdAt - b.createdAt),
    [comments]
  );
  const resolvedCount = sorted.filter(c => c.resolved).length;
  const visible = showResolved ? sorted : sorted.filter(c => !c.resolved);
  const openCount = sorted.length - resolvedCount;

  return (
    <div className={styles.wrapper} data-eclipses-comments>
      <section className={styles.section}>
        <div className={styles.header}>
          <span>Comentários</span>
          {openCount ? <span className={styles.count}>{openCount}</span> : null}
          <span className={styles.headerSpacer} />
          {resolvedCount ? (
            <button
              type="button"
              className={styles.toggle}
              onClick={() => setShowResolved(v => !v)}
            >
              {showResolved
                ? 'Ocultar resolvidos'
                : `Mostrar resolvidos (${resolvedCount})`}
            </button>
          ) : null}
        </div>
        {visible.length === 0 && !loading && !canCreate ? (
          <div className={styles.empty}>Nenhum comentário ainda.</div>
        ) : null}
        {visible.map(comment => (
          <Thread key={comment.id} entity={entity} comment={comment} />
        ))}
        {canCreate ? <DraftInput entity={entity} kind="comment" /> : null}
      </section>
    </div>
  );
};

/** Mounted after the editor content; renders only on the right page kinds */
export const EclipsesPageComments = ({ docId }: { docId: string }) => {
  const { kind } = usePageKind(docId);
  if (!kind || !KINDS_WITH_COMMENTS.has(kind)) return null;
  return <CommentsSection docId={docId} />;
};
