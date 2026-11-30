// EclipSes: media library. Each file of the workspace "Arquivos" page is a row
// of the `mediaLibrary` table doc; its row ID is a long random secret that
// makes the public link (/api/files/<workspace>/<id>/<name>), usable in embeds.
export const MEDIA_LIBRARY_TABLE = 'mediaLibrary';

export type MediaLibraryRow = {
  id: string;
  key: string;
  name: string;
  type?: string;
  size?: number;
  folder?: string;
  createdAt?: number;
};

export function mediaFilePath(workspaceId: string, row: MediaLibraryRow) {
  return `/api/files/${workspaceId}/${row.id}/${encodeURIComponent(row.name || 'arquivo')}`;
}
