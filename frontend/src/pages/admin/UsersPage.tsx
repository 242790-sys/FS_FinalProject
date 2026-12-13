import { CircleCheck, CircleSlash, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router';
import { changeUserRole, changeUserStatus, listUsers } from '../../api/admin';
import { getErrorMessage } from '../../api/errors';
import { RightRailContent } from '../../components/layout/RightRail';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { FormError, Input, Select } from '../../components/ui/Field';
import { EmptyState } from '../../components/ui/EmptyState';
import { Pagination } from '../../components/ui/Pagination';
import { PageLoader } from '../../components/ui/Spinner';
import { useToast } from '../../components/ui/toast-context';
import { useAuth } from '../../context/auth';
import { useDebounce } from '../../hooks/useDebounce';
import { formatDate, formatDateTime } from '../../lib/format';
import { ROLES, ROLE_LABELS, type PageMeta, type Role, type UserDto } from '../../types';

type Pending =
  | { kind: 'role'; user: UserDto; role: Role }
  | { kind: 'status'; user: UserDto; isActive: boolean };

const LOAD_FAILED = "Couldn't load users. Check your connection and try again.";

export default function UsersPage() {
  const { user: me } = useAuth();
  const toast = useToast();
  // `?q=` pre-fills the search (links from the activity log use it).
  const [searchParams] = useSearchParams();
  const [search, setSearch] = useState(() => searchParams.get('q') ?? '');
  const [role, setRole] = useState<Role | ''>('');
  const [active, setActive] = useState<'' | 'true' | 'false'>('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(10);
  const debouncedSearch = useDebounce(search.trim(), 300);

  const [rows, setRows] = useState<UserDto[] | null>(null);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    listUsers({ search: debouncedSearch, role, isActive: active, page, limit })
      .then((res) => {
        if (cancelled) return;
        setRows(res.data);
        setMeta(res.meta);
        setLoadError(null);
      })
      .catch((err) => {
        if (!cancelled) setLoadError(getErrorMessage(err, LOAD_FAILED));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, role, active, page, limit, reload]);

  // Any filter change restarts from page 1 (and shows the loading state).
  function changeFilter<T>(setter: (v: T) => void) {
    return (value: T) => {
      setter(value);
      setPage(1);
      setLoading(true);
    };
  }

  function goTo(nextPage: number) {
    setPage(nextPage);
    setLoading(true);
  }

  function closeDialog() {
    if (busy) return;
    setPending(null);
    setActionError(null);
  }

  async function confirm() {
    if (!pending) return;
    setBusy(true);
    setActionError(null);
    try {
      const updated =
        pending.kind === 'role'
          ? await changeUserRole(pending.user.id, pending.role)
          : await changeUserStatus(pending.user.id, pending.isActive);
      setRows((list) => list?.map((u) => (u.id === updated.id ? updated : u)) ?? null);
      toast(
        pending.kind === 'role'
          ? `${updated.name}'s role changed to ${ROLE_LABELS[updated.role]}`
          : updated.isActive
            ? `${updated.name}'s account was reactivated`
            : `${updated.name}'s account was deactivated`,
      );
      setPending(null);
    } catch (err) {
      setActionError(getErrorMessage(err, "Couldn't save the change. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  const filtersActive = !!(debouncedSearch || role || active);

  return (
    <div className="page">
      <title>Users · Sonder</title>
      <div className="page-header">
        <div>
          <h1>Users</h1>
          <p>Change roles and deactivate accounts. Every change is recorded in the activity log.</p>
        </div>
      </div>

      <RightRailContent>
        <section className="rail-section">
          <h2>About role changes</h2>
          <ul>
            <li>Changing a role or deactivating an account signs that person out.</li>
            <li>You can't change your own role or status. Ask another admin.</li>
          </ul>
        </section>
      </RightRailContent>

      <div className="filters" role="search" aria-label="Filter users">
        <div className="filters-wide">
          <Input
            label="Search"
            type="search"
            placeholder="Name or email"
            value={search}
            onChange={(e) => changeFilter(setSearch)(e.target.value)}
          />
        </div>
        <Select
          label="Role"
          value={role}
          onChange={(e) => changeFilter(setRole)(e.target.value as Role | '')}
        >
          <option value="">All roles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
        <Select
          label="Status"
          value={active}
          onChange={(e) => changeFilter(setActive)(e.target.value as '' | 'true' | 'false')}
        >
          <option value="">All statuses</option>
          <option value="true">Active</option>
          <option value="false">Deactivated</option>
        </Select>
      </div>

      {loadError && (
        <div className="table-state">
          <FormError>{loadError}</FormError>
          <Button
            className="retry-button"
            onClick={() => {
              setLoading(true);
              setReload((n) => n + 1);
            }}
          >
            Try again
          </Button>
        </div>
      )}

      {!loadError && rows === null && <PageLoader label="Loading users…" />}

      {!loadError && rows !== null && rows.length === 0 && (
        <EmptyState
          message={filtersActive ? 'No users match these filters.' : 'No users yet.'}
          action={
            filtersActive ? (
              <Button
                icon={<Search size={16} aria-hidden="true" />}
                onClick={() => {
                  setSearch('');
                  setRole('');
                  setActive('');
                  goTo(1);
                }}
              >
                Clear filters
              </Button>
            ) : undefined
          }
        />
      )}

      {!loadError && rows !== null && rows.length > 0 && (
        <div className={loading ? 'loading-overlay' : undefined} aria-busy={loading}>
          <table className="data-table">
            <caption className="visually-hidden">Users</caption>
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">Status</th>
                <th scope="col">Joined</th>
                <th scope="col">Last login</th>
                <th scope="col">
                  <span className="visually-hidden">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => {
                const isSelf = u.id === me?.id;
                const noteId = `self-note-${u.id}`;
                return (
                  <tr key={u.id}>
                    <td data-label="Name">
                      <div>
                        <div className="cell-primary">
                          {u.name}
                          {isSelf && <span className="muted"> (you)</span>}
                        </div>
                        <div className="cell-sub">{u.email}</div>
                        {isSelf && (
                          <span id={noteId} className="cell-note">
                            You can't change your own role or status.
                          </span>
                        )}
                      </div>
                    </td>
                    <td data-label="Role">
                      <label className="visually-hidden" htmlFor={`role-${u.id}`}>
                        Role for {u.name}
                      </label>
                      <select
                        id={`role-${u.id}`}
                        className="input select"
                        value={u.role}
                        disabled={isSelf}
                        aria-describedby={isSelf ? noteId : undefined}
                        onChange={(e) =>
                          setPending({ kind: 'role', user: u, role: e.target.value as Role })
                        }
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_LABELS[r]}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td data-label="Status">
                      <span className="status-text">
                        {u.isActive ? (
                          <CircleCheck size={16} aria-hidden="true" />
                        ) : (
                          <CircleSlash size={16} aria-hidden="true" />
                        )}
                        {u.isActive ? 'Active' : 'Deactivated'}
                      </span>
                    </td>
                    <td data-label="Joined">{formatDate(u.createdAt)}</td>
                    <td data-label="Last login">{formatDateTime(u.lastLoginAt)}</td>
                    <td data-label="Actions">
                      <Button
                        size="sm"
                        variant={u.isActive ? 'danger' : 'secondary'}
                        disabled={isSelf}
                        aria-describedby={isSelf ? noteId : undefined}
                        aria-label={`${u.isActive ? 'Deactivate' : 'Reactivate'} ${u.name}`}
                        onClick={() =>
                          setPending({ kind: 'status', user: u, isActive: !u.isActive })
                        }
                      >
                        {u.isActive ? 'Deactivate' : 'Reactivate'}
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {meta && (
            <Pagination
              page={meta.page}
              totalPages={meta.totalPages}
              total={meta.total}
              limit={meta.limit}
              onPageChange={goTo}
              onLimitChange={(l) => {
                setLimit(l);
                goTo(1);
              }}
              label="Users pages"
            />
          )}
        </div>
      )}

      <ConfirmDialog
        open={pending?.kind === 'role'}
        title="Change role?"
        confirmLabel="Change role"
        onConfirm={confirm}
        onCancel={closeDialog}
        busy={busy}
        error={actionError}
      >
        {pending?.kind === 'role' && (
          <p>
            Change {pending.user.name}'s role from {ROLE_LABELS[pending.user.role]} to{' '}
            {ROLE_LABELS[pending.role]}? They'll need to log in again.
          </p>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={pending?.kind === 'status'}
        title={
          pending?.kind === 'status' && !pending.isActive
            ? 'Deactivate account?'
            : 'Reactivate account?'
        }
        confirmLabel={
          pending?.kind === 'status' && !pending.isActive
            ? 'Deactivate account'
            : 'Reactivate account'
        }
        onConfirm={confirm}
        onCancel={closeDialog}
        busy={busy}
        error={actionError}
      >
        {pending?.kind === 'status' && (
          <p>
            {pending.isActive
              ? `${pending.user.name} will be able to log in again.`
              : `${pending.user.name} won't be able to log in until an admin reactivates the account.`}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
