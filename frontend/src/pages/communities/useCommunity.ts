import { getCommunity } from '../../api/communities';
import { useLoad } from '../../components/communities/useLoad';
import { useAuth } from '../../context/auth';

/** One community as the current person sees it. Never shows an older answer while loading. */
export function useCommunity(slug: string) {
  const { user, status } = useAuth();
  const viewer = status === 'loading' ? null : (user?.id ?? 'visitor');
  const state = useLoad(
    viewer && `${slug}|${viewer}`,
    () => getCommunity(slug),
    "Couldn't load this community. Try again in a moment.",
  );
  return { ...state, community: state.loading ? undefined : state.data };
}
