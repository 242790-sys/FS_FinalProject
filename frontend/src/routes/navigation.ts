import {
  Activity,
  BarChart3,
  BookMarked,
  ClipboardCheck,
  FileText,
  Home,
  LayoutDashboard,
  type LucideIcon,
  MessageSquareWarning,
  Search,
  Send,
  Settings,
  Sparkles,
  Tags,
  TrendingUp,
  User,
  Users,
  UsersRound,
} from 'lucide-react';
import type { Role } from '../types';

export interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  /** Match the path exactly (for "/" and "/admin"). */
  end?: boolean;
}

export interface NavGroup {
  id: 'reader' | 'writer' | 'editor' | 'admin';
  /** Visible group heading; the reader group has none. */
  label?: string;
  items: NavItem[];
}

const READER: NavGroup = {
  id: 'reader',
  items: [
    { label: 'Home', to: '/', icon: Home, end: true },
    { label: 'Search', to: '/search', icon: Search },
    { label: 'Communities', to: '/communities', icon: UsersRound },
    { label: 'Library', to: '/library', icon: BookMarked },
    { label: 'Profile', to: '/settings/profile', icon: User },
  ],
};

const WRITER: NavGroup = {
  id: 'writer',
  label: 'Writing',
  items: [
    { label: 'My stories', to: '/me/stories', icon: FileText },
    { label: 'Stats', to: '/me/stats', icon: TrendingUp },
  ],
};

const EDITOR: NavGroup = {
  id: 'editor',
  label: 'Editorial',
  items: [
    { label: 'Review queue', to: '/editor/queue', icon: ClipboardCheck },
    { label: 'Publish queue', to: '/editor/publish', icon: Send },
    { label: 'Moderation', to: '/editor/moderation', icon: MessageSquareWarning },
    { label: 'Editorial stats', to: '/editor/stats', icon: BarChart3 },
  ],
};

const ADMIN: NavGroup = {
  id: 'admin',
  label: 'Admin',
  items: [
    { label: 'Dashboard', to: '/admin', icon: LayoutDashboard, end: true },
    { label: 'Users', to: '/admin/users', icon: Users },
    { label: 'Categories & tags', to: '/admin/taxonomy', icon: Tags },
    { label: 'Activity log', to: '/admin/activity', icon: Activity },
    { label: 'AI metrics', to: '/admin/ai', icon: Sparkles },
    { label: 'Settings', to: '/admin/settings', icon: Settings },
  ],
};

const GUEST: NavGroup = {
  id: 'reader',
  items: READER.items.filter((item) => item.to === '/' || item.to === '/communities'),
};

/**
 * Left rail items per role (docs/07 §3). Writer and Editor each add their own group
 * to the reader items; Admin sees every group because it can use writer, editor and
 * admin screens. Logged-out visitors see Home and Communities.
 */
export function navGroupsFor(role: Role | null | undefined): NavGroup[] {
  switch (role) {
    case 'READER':
      return [READER];
    case 'WRITER':
      return [READER, WRITER];
    case 'EDITOR':
      return [READER, EDITOR];
    case 'ADMIN':
      return [READER, WRITER, EDITOR, ADMIN];
    default:
      return [GUEST];
  }
}

export const WRITE_ROLES: Role[] = ['WRITER', 'ADMIN'];
