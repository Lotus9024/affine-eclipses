// EclipSes: a workspace linked to another by a shared folder (plugins/copilot/
// mcp/shared-folders.ts) shows pages whose images were uploaded to the other
// workspace. When a blob is not in the requested workspace, the blob route
// looks for it in the linked workspaces too.

type PartnersOf = (workspaceId: string) => string[];

let partnersOf: PartnersOf = () => [];

export function setEclipsesBlobPartners(fn: PartnersOf) {
  partnersOf = fn;
}

export function eclipsesBlobPartners(workspaceId: string): string[] {
  try {
    return partnersOf(workspaceId);
  } catch {
    return [];
  }
}
