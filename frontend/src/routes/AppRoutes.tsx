import { lazy } from 'react';
import { Route, Routes } from 'react-router';
import { AppShell } from '../components/layout/AppShell';
import { ReviewQueuePage } from '../pages/editor/ReviewQueuePage';
import { ArticlePage } from '../pages/public/ArticlePage';
import { AuthorPage } from '../pages/public/AuthorPage';
import { HomePage } from '../pages/public/HomePage';
import { LoginPage } from '../pages/public/LoginPage';
import { NotFoundPage } from '../pages/public/NotFoundPage';
import { PlaceholderPage } from '../pages/public/PlaceholderPage';
import { RegisterPage } from '../pages/public/RegisterPage';
import { SearchPage } from '../pages/public/SearchPage';
import { CategoryPage, TagPage } from '../pages/public/TopicPages';
import { MyStoriesPage } from '../pages/writer/MyStoriesPage';
import { GuestOnlyRoute, ProtectedRoute } from './ProtectedRoute';

// Route-level code splitting for screens most visitors never open (NFR-01).
const ProfileSettingsPage = lazy(() => import('../pages/account/ProfileSettingsPage'));
const AdminDashboardPage = lazy(() => import('../pages/admin/AdminDashboardPage'));
const UsersPage = lazy(() => import('../pages/admin/UsersPage'));
const ActivityLogsPage = lazy(() => import('../pages/admin/ActivityLogsPage'));
const TaxonomyPage = lazy(() => import('../pages/admin/TaxonomyPage'));
// Recharts ships only with the chart pages (AI metrics and the M8 dashboards).
const AiMetricsPage = lazy(() => import('../pages/admin/AiMetricsPage'));
const WriterStatsPage = lazy(() => import('../pages/writer/WriterStatsPage'));
const EditorStatsPage = lazy(() => import('../pages/editor/EditorStatsPage'));
// TipTap is large; only writers download it.
const ArticleEditorPage = lazy(() => import('../pages/writer/ArticleEditorPage'));
const ReviewWorkspacePage = lazy(() => import('../pages/editor/ReviewWorkspacePage'));
const PublishQueuePage = lazy(() => import('../pages/editor/PublishQueuePage'));
const VersionHistoryPage = lazy(() => import('../pages/writer/VersionHistoryPage'));
const LibraryPage = lazy(() => import('../pages/account/LibraryPage'));
const NotificationsPage = lazy(() => import('../pages/account/NotificationsPage'));
const CommunitiesPage = lazy(() => import('../pages/communities/CommunitiesPage'));
const CommunityPage = lazy(() => import('../pages/communities/CommunityPage'));
const CommunityPostPage = lazy(() => import('../pages/communities/PostPage'));
const NewPostPage = lazy(() => import('../pages/communities/NewPostPage'));
const ManageCommunityPage = lazy(() => import('../pages/communities/ManageCommunityPage'));
const ModerationPage = lazy(() => import('../pages/editor/ModerationPage'));

const soon = (title: string) => <PlaceholderPage title={title} />;

export function AppRoutes() {
  return (
    <Routes>
      <Route
        path="/login"
        element={
          <GuestOnlyRoute>
            <LoginPage />
          </GuestOnlyRoute>
        }
      />
      <Route
        path="/register"
        element={
          <GuestOnlyRoute>
            <RegisterPage />
          </GuestOnlyRoute>
        }
      />

      <Route element={<AppShell />}>
        <Route index element={<HomePage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="article/:slug" element={<ArticlePage />} />
        <Route path="category/:slug" element={<CategoryPage />} />
        <Route path="tag/:slug" element={<TagPage />} />
        <Route path="author/:id" element={<AuthorPage />} />
        <Route path="communities" element={<CommunitiesPage />} />
        <Route path="communities/:slug" element={<CommunityPage />} />
        <Route path="communities/:slug/posts/:id" element={<CommunityPostPage />} />

        <Route element={<ProtectedRoute />}>
          <Route path="library" element={<LibraryPage />} />
          <Route path="communities/:slug/new" element={<NewPostPage />} />
          <Route path="communities/:slug/manage" element={<ManageCommunityPage />} />
          <Route path="notifications" element={<NotificationsPage />} />
          <Route path="settings/profile" element={<ProfileSettingsPage />} />
        </Route>

        <Route element={<ProtectedRoute roles={['WRITER', 'ADMIN']} />}>
          <Route path="me/stories" element={<MyStoriesPage />} />
          <Route path="me/stats" element={<WriterStatsPage />} />
          {/* One optional-segment route so /write → /write/:id after the first save keeps the editor mounted. */}
          <Route path="write/:id?" element={<ArticleEditorPage />} />
        </Route>

        {/* Authors see their own history; editors reach it from the review workspace. */}
        <Route element={<ProtectedRoute roles={['WRITER', 'EDITOR', 'ADMIN']} />}>
          <Route path="write/:id/versions" element={<VersionHistoryPage />} />
        </Route>

        <Route element={<ProtectedRoute roles={['EDITOR', 'ADMIN']} />}>
          <Route path="editor/queue" element={<ReviewQueuePage />} />
          <Route path="editor/review/:id" element={<ReviewWorkspacePage />} />
          <Route path="editor/publish" element={<PublishQueuePage />} />
          <Route path="editor/moderation" element={<ModerationPage />} />
          <Route path="editor/stats" element={<EditorStatsPage />} />
        </Route>

        <Route element={<ProtectedRoute roles={['ADMIN']} />}>
          <Route path="admin" element={<AdminDashboardPage />} />
          <Route path="admin/users" element={<UsersPage />} />
          <Route path="admin/activity" element={<ActivityLogsPage />} />
          <Route path="admin/taxonomy" element={<TaxonomyPage />} />
          <Route path="admin/ai" element={<AiMetricsPage />} />
          <Route path="admin/settings" element={soon('Settings')} />
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
