// EclipSes: action drawn in a sidebar tree row while the sidebar
// configuration mode is open (the delete button of a folder or of a link).
// The organize folder node provides it; the first tree row below consumes it
// and clears it for its own children, so nested rows do not inherit it.
import { createContext, type ReactNode } from 'react';

export const SidebarEditActionContext = createContext<ReactNode>(null);
