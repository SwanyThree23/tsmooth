import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  ReactNode,
} from 'react';

export type WorkspaceRole = 'owner' | 'admin' | 'editor' | 'moderator' | 'viewer';

export interface Workspace {
  id: string;
  slug: string;
  name: string;
  plan: 'free' | 'creator' | 'pro' | 'studio';
  owner_id: string;
  avatar_url: string | null;
  brand_colors: Record<string, string>;
  stripe_account_id: string | null;
  created_at: string;
  role: WorkspaceRole;
}

const PERMISSIONS: Record<string, WorkspaceRole[]> = {
  'manage:billing':       ['owner'],
  'delete:workspace':     ['owner'],
  'manage:workspace':     ['owner', 'admin'],
  'invite:members':       ['owner', 'admin'],
  'manage:members':       ['owner', 'admin'],
  'manage:destinations':  ['owner', 'admin', 'editor'],
  'edit:stream_metadata': ['owner', 'admin', 'editor'],
  'manage:content':       ['owner', 'admin', 'editor'],
  'trigger:ad_break':     ['owner', 'admin', 'editor'],
  'moderate:chat':        ['owner', 'admin', 'editor', 'moderator'],
  'manage:alerts':        ['owner', 'admin', 'editor', 'moderator'],
  'manage:polls':         ['owner', 'admin', 'editor', 'moderator'],
  'view:analytics':       ['owner', 'admin', 'editor', 'moderator', 'viewer'],
  'view:stream':          ['owner', 'admin', 'editor', 'moderator', 'viewer'],
};

interface WorkspaceCtx {
  workspace: Workspace | null;
  myWorkspaces: Workspace[];
  loading: boolean;
  can: (action: string) => boolean;
  switchTo: (slug: string) => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<WorkspaceCtx | null>(null);

function api(path: string, opts?: RequestInit) {
  const token = localStorage.getItem('token');
  return fetch(`/api${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts?.headers ?? {}),
    },
  }).then(r => r.json());
}

export function WorkspaceProvider({
  children,
  slug,
}: {
  children: ReactNode;
  slug?: string;
}) {
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [myWorkspaces, setMyWorkspaces] = useState<Workspace[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const mine = await api('/workspaces/mine');
      setMyWorkspaces(Array.isArray(mine) ? mine : []);

      const target = slug
        ? (Array.isArray(mine) ? mine.find((w: Workspace) => w.slug === slug) : null)
        : (Array.isArray(mine) ? mine[0] : null);
      setWorkspace(target ?? null);
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => { refresh(); }, [refresh]);

  const switchTo = useCallback(
    (newSlug: string) => {
      const target = myWorkspaces.find(w => w.slug === newSlug);
      if (target) setWorkspace(target);
    },
    [myWorkspaces]
  );

  const can = useCallback(
    (action: string): boolean => {
      if (!workspace) return false;
      return PERMISSIONS[action]?.includes(workspace.role) ?? false;
    },
    [workspace]
  );

  return (
    <Ctx.Provider value={{ workspace, myWorkspaces, loading, can, switchTo, refresh }}>
      {children}
    </Ctx.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useWorkspace must be used inside WorkspaceProvider');
  return ctx;
}

export { api as workspaceApi };
