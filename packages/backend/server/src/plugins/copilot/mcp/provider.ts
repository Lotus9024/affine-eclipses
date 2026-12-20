import { Injectable } from '@nestjs/common';
import { McpAccessMode, PrismaClient } from '@prisma/client';
import z from 'zod/v3';

import { URLHelper } from '../../../base';
import { publishCommentChanged } from '../../../core/comment/realtime';
import { DocReader, DocWriter } from '../../../core/doc';
import { PermissionAccess } from '../../../core/permission';
import { RealtimePublisher } from '../../../core/realtime';
import { WorkspaceBlobStorage } from '../../../core/storage';
import { Models } from '../../../models';
import { DocumentRetrievalService } from '../retrieval/document';
import { buildBrandAccessTools, EclipsesBrandAccess } from './brand-access';
import { buildBrandSplitTools, EclipsesSharedFolders } from './shared-folders';
import { buildEclipsesTools } from './eclipses-tools';
import { buildEclipsesAiTools } from './eclipses-tools-ai';
import { buildEclipsesContentTools } from './eclipses-tools-content';
import { buildEclipsesPendenciasTools } from './eclipses-tools-pendencias';
import { WorkspaceMcpData } from './workspace-data';

type McpTextContent = {
  type: 'text';
  text: string;
};

export type WorkspaceMcpToolResult = {
  content: McpTextContent[];
  isError?: boolean;
};

export type WorkspaceMcpToolDefinition = {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  execute: (
    args: Record<string, unknown>,
    options: { signal: AbortSignal }
  ) => Promise<WorkspaceMcpToolResult>;
};

export type WorkspaceMcpServer = {
  name: string;
  version: string;
  tools: WorkspaceMcpToolDefinition[];
};

type ToolExecutorInput<T extends z.ZodTypeAny> = {
  name: string;
  title: string;
  description: string;
  parser: T;
  inputSchema: Record<string, unknown>;
  execute: (
    args: z.infer<T>,
    options: { signal: AbortSignal }
  ) => Promise<WorkspaceMcpToolResult>;
};

function toolText(text: string): WorkspaceMcpToolResult {
  return {
    content: [{ type: 'text', text }],
  };
}

function toolError(message: string): WorkspaceMcpToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text: message }],
  };
}

function toInputError(error: z.ZodError) {
  const details = error.issues
    .map(issue => {
      const path = issue.path.join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join('; ');
  return toolError(`Invalid arguments: ${details || 'Invalid input'}`);
}

function abortIfNeeded(
  signal: AbortSignal
): WorkspaceMcpToolResult | undefined {
  if (signal.aborted) return toolError('Request aborted.');
  return;
}

function defineTool<T extends z.ZodTypeAny>(
  config: ToolExecutorInput<T>
): WorkspaceMcpToolDefinition {
  return {
    name: config.name,
    title: config.title,
    description: config.description,
    inputSchema: config.inputSchema,
    execute: async (args, options) => {
      const aborted = abortIfNeeded(options.signal);
      if (aborted) return aborted;

      const parsed = config.parser.safeParse(args ?? {});
      if (!parsed.success) return toInputError(parsed.error);
      return await config.execute(parsed.data, options);
    },
  };
}

@Injectable()
export class WorkspaceMcpProvider {
  constructor(
    private readonly ac: PermissionAccess,
    private readonly reader: DocReader,
    private readonly writer: DocWriter,
    private readonly retrieval: DocumentRetrievalService,
    private readonly db: PrismaClient,
    private readonly data: WorkspaceMcpData,
    private readonly models: Models,
    private readonly blobs: WorkspaceBlobStorage,
    private readonly url: URLHelper,
    private readonly realtime: RealtimePublisher,
    private readonly brandAccess: EclipsesBrandAccess,
    private readonly sharedFolders: EclipsesSharedFolders
  ) {}

  async for(
    userId: string,
    workspaceId: string,
    accessMode: McpAccessMode = McpAccessMode.READ_ONLY
  ): Promise<WorkspaceMcpServer> {
    await this.ac.user(userId).workspace(workspaceId).assert('Workspace.Read');

    const readDocument = defineTool({
      name: 'read_document',
      title: 'Read Document',
      description: 'Read a document with given ID',
      parser: z.object({ docId: z.string() }),
      inputSchema: {
        type: 'object',
        properties: {
          docId: { type: 'string' },
        },
        required: ['docId'],
        additionalProperties: false,
      },
      execute: async ({ docId }, options) => {
        const notFoundError = toolError(`Doc with id ${docId} not found.`);

        const accessible = await this.ac
          .user(userId)
          .workspace(workspaceId)
          .doc(docId)
          .can('Doc.Read');
        if (!accessible) return notFoundError;

        const abortedAfterPermission = abortIfNeeded(options.signal);
        if (abortedAfterPermission) return abortedAfterPermission;

        const content = await this.reader.getDocMarkdown(
          workspaceId,
          docId,
          false
        );
        if (!content) return notFoundError;

        const abortedAfterRead = abortIfNeeded(options.signal);
        if (abortedAfterRead) return abortedAfterRead;

        return toolText(content.markdown);
      },
    });

    const docSearch = defineTool({
      name: 'doc_search',
      title: 'Document Search',
      description:
        'Search persisted workspace documents and return bounded passages with Page or canvas locators. Retrieval strategy is selected by the server and never includes files, blobs, attachments, or the web.',
      parser: z.object({
        query: z.string().trim().min(1).max(2000),
        doc_ids: z.array(z.string().min(1).max(128)).max(50).optional(),
        limit: z.number().int().min(1).max(20).optional(),
      }),
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          doc_ids: {
            type: 'array',
            items: { type: 'string' },
            maxItems: 50,
          },
          limit: { type: 'integer', minimum: 1, maximum: 20 },
        },
        required: ['query'],
        additionalProperties: false,
      },
      execute: async ({ query, doc_ids, limit }, options) => {
        let result: Awaited<ReturnType<DocumentRetrievalService['search']>>;
        try {
          result = await this.retrieval.search(
            { user: userId, workspace: workspaceId },
            query,
            doc_ids,
            limit ?? 10,
            options.signal
          );
        } catch (error) {
          return toolError(
            `Search is not available on this server (${error instanceof Error ? error.message : 'unknown error'}). Use list_documents and read_document instead.`
          );
        }
        return toolText(
          JSON.stringify({
            retrieval_mode: result.retrievalMode,
            degraded_reason: result.degradedReason,
            hits: result.hits.map(hit => ({
              doc_id: hit.docId,
              title: hit.title,
              excerpt: hit.excerpt,
              visibility: hit.visibility,
              block_id: hit.blockId,
              element_id: hit.elementId,
              frame_id: hit.frameId,
            })),
          })
        );
      },
    });

    // EclipSes: lists every page of the workspace, so a client can find
    // documents without the search backend.
    const listDocuments = defineTool({
      name: 'list_documents',
      title: 'List Documents',
      description:
        'List the documents (pages) of the workspace with their ID, title, a short summary and last update time, newest first. Use the ID with read_document.',
      parser: z.object({
        limit: z.number().int().min(1).max(200).optional(),
        offset: z.number().int().min(0).optional(),
      }),
      inputSchema: {
        type: 'object',
        properties: {
          limit: { type: 'integer', minimum: 1, maximum: 200 },
          offset: { type: 'integer', minimum: 0 },
        },
        additionalProperties: false,
      },
      execute: async ({ limit, offset }, options) => {
        const snapshots = await this.db.snapshot.findMany({
          where: {
            workspaceId,
            NOT: [
              { id: workspaceId },
              { id: { startsWith: 'db$' } },
              { id: { startsWith: 'userdata$' } },
            ],
          },
          select: { id: true, updatedAt: true },
          orderBy: { updatedAt: 'desc' },
        });

        const documents: {
          doc_id: string;
          title: string;
          summary: string;
          updated_at: string;
        }[] = [];
        const skip = offset ?? 0;
        const take = limit ?? 50;
        let seen = 0;
        for (const snapshot of snapshots) {
          const aborted = abortIfNeeded(options.signal);
          if (aborted) return aborted;
          if (documents.length >= take) break;

          const accessible = await this.ac
            .user(userId)
            .workspace(workspaceId)
            .doc(snapshot.id)
            .can('Doc.Read');
          if (!accessible) continue;

          const content = await this.reader
            .getDocContent(workspaceId, snapshot.id)
            .catch(() => null);
          // not a page (or an empty one that cannot be parsed)
          if (!content) continue;

          if (seen++ < skip) continue;
          documents.push({
            doc_id: snapshot.id,
            title: content.title || 'Untitled',
            summary: content.summary ?? '',
            updated_at: snapshot.updatedAt.toISOString(),
          });
        }

        return toolText(JSON.stringify({ documents }));
      },
    });

    const tools = [readDocument, docSearch, listDocuments];

    // EclipSes: write tools are available in every build, not only canary.
    if (accessMode === McpAccessMode.READ_WRITE) {
      const createDocument = defineTool({
        name: 'create_document',
        title: 'Create Document',
        description:
          'Create a new document in the workspace with the given title and markdown content. Returns the ID of the created document. This tool not support insert or update database block and image yet.',
        parser: z.object({
          title: z.string().min(1),
          content: z.string(),
        }),
        inputSchema: {
          type: 'object',
          properties: {
            title: {
              type: 'string',
              description: 'The title of the new document',
            },
            content: {
              type: 'string',
              description: 'The markdown content for the document body',
            },
          },
          required: ['title', 'content'],
          additionalProperties: false,
        },
        execute: async ({ title, content }, options) => {
          try {
            await this.ac
              .user(userId)
              .workspace(workspaceId)
              .assert('Workspace.CreateDoc');

            const abortedAfterPermission = abortIfNeeded(options.signal);
            if (abortedAfterPermission) return abortedAfterPermission;

            const sanitizedTitle = title.replace(/[\r\n]+/g, ' ').trim();
            if (!sanitizedTitle) throw new Error('Title cannot be empty');
            const strippedContent = content.replace(
              /^[ \t]{0,3}#\s+[^\n]*#*\s*\n*/,
              ''
            );
            const result = await this.writer.createDoc(
              workspaceId,
              sanitizedTitle,
              strippedContent,
              userId
            );

            return toolText(
              JSON.stringify({
                success: true,
                docId: result.docId,
                message: `Document "${title}" created successfully`,
              })
            );
          } catch (error) {
            return toolError(
              `Failed to create document: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
          }
        },
      });

      const updateDocument = defineTool({
        name: 'update_document',
        title: 'Update Document',
        description:
          'Update an existing document with new markdown content (body only). Uses structural diffing to apply minimal changes, preserving document history and enabling real-time collaboration. This does NOT update the document title. This tool not support insert or update database block and image yet.',
        parser: z.object({
          docId: z.string(),
          content: z.string(),
        }),
        inputSchema: {
          type: 'object',
          properties: {
            docId: {
              type: 'string',
              description: 'The ID of the document to update',
            },
            content: {
              type: 'string',
              description:
                'The complete new markdown content for the document body (do NOT include a title H1)',
            },
          },
          required: ['docId', 'content'],
          additionalProperties: false,
        },
        execute: async ({ docId, content }, options) => {
          const notFoundError = toolError(`Doc with id ${docId} not found.`);

          const accessible = await this.ac
            .user(userId)
            .workspace(workspaceId)
            .doc(docId)
            .can('Doc.Update');
          if (!accessible) return notFoundError;

          const abortedBeforeWrite = abortIfNeeded(options.signal);
          if (abortedBeforeWrite) return abortedBeforeWrite;

          try {
            await this.writer.updateDoc(workspaceId, docId, content, userId);
            return toolText(
              JSON.stringify({
                success: true,
                docId,
                message: 'Document updated successfully',
              })
            );
          } catch (error) {
            return toolError(
              `Failed to update document: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
          }
        },
      });

      const updateDocumentMeta = defineTool({
        name: 'update_document_meta',
        title: 'Update Document Metadata',
        description: 'Update document metadata (currently title only).',
        parser: z.object({
          docId: z.string(),
          title: z.string().min(1),
        }),
        inputSchema: {
          type: 'object',
          properties: {
            docId: {
              type: 'string',
              description: 'The ID of the document to update',
            },
            title: {
              type: 'string',
              description: 'The new document title',
            },
          },
          required: ['docId', 'title'],
          additionalProperties: false,
        },
        execute: async ({ docId, title }, options) => {
          const notFoundError = toolError(`Doc with id ${docId} not found.`);

          const accessible = await this.ac
            .user(userId)
            .workspace(workspaceId)
            .doc(docId)
            .can('Doc.Update');
          if (!accessible) return notFoundError;

          const abortedAfterPermission = abortIfNeeded(options.signal);
          if (abortedAfterPermission) return abortedAfterPermission;

          try {
            const sanitizedTitle = title.replace(/[\r\n]+/g, ' ').trim();
            if (!sanitizedTitle) throw new Error('Title cannot be empty');

            await this.writer.updateDocMeta(
              workspaceId,
              docId,
              { title: sanitizedTitle },
              userId
            );

            return toolText(
              JSON.stringify({
                success: true,
                docId,
                message: 'Document title updated successfully',
              })
            );
          } catch (error) {
            return toolError(
              `Failed to update document metadata: ${error instanceof Error ? error.message : 'Unknown error'}`
            );
          }
        },
      });

      tools.push(createDocument, updateDocument, updateDocumentMeta);
    }

    // EclipSes: sidebar tree, icons, tags, trash, properties and raw access.
    const eclipses = {
      userId,
      workspaceId,
      readWrite: accessMode === McpAccessMode.READ_WRITE,
      ac: this.ac,
      data: this.data,
      db: this.db,
    };
    const content = {
      ...eclipses,
      models: this.models,
      blobs: this.blobs,
      link: (path: string) => this.url.link(path),
    };
    const pendencias = {
      ...content,
      writer: this.writer,
      commentChanged: (docId: string) =>
        publishCommentChanged(this.realtime, workspaceId, docId),
    };
    tools.push(
      ...buildEclipsesTools(eclipses),
      ...buildEclipsesContentTools(content),
      ...buildEclipsesPendenciasTools(pendencias),
      ...buildEclipsesAiTools(pendencias),
      ...buildBrandAccessTools({ ...eclipses, brandAccess: this.brandAccess }),
      ...buildBrandSplitTools({
        ...eclipses,
        models: this.models,
        sharedFolders: this.sharedFolders,
      })
    );

    // EclipSes: new ticket pages and AI profiles get their brand access soon
    for (const tool of tools) {
      if (tool.name !== 'pendencia_create' && tool.name !== 'ai_profile_create')
        continue;
      const execute = tool.execute;
      tool.execute = async (args, options) => {
        const result = await execute(args, options);
        if (!result.isError) this.brandAccess.schedule(workspaceId);
        return result;
      };
    }

    return {
      name: `AFFiNE MCP Server for Workspace ${workspaceId}`,
      version: '1.0.1',
      tools,
    };
  }
}
