import type { PlatformRole } from '@pika-tactics/types';
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  Input,
  Panel,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '@pika-tactics/ui';
import { Search } from 'lucide-react';
import { getFormatter, getTranslations } from 'next-intl/server';
import { enterLocale } from '@/i18n/locale';
import { UserActions } from '@/features/admin/user-actions';
import { Link } from '@/i18n/navigation';
import { apiServerFetch, getCurrentUser } from '@/lib/api-server';

interface AdminUser {
  id: string;
  steamId64: string;
  name: string;
  avatarUrl: string | null;
  platformRole: PlatformRole;
  bannedAt: string | null;
  createdAt: string;
  lastLoginAt: string | null;
}

export default async function AdminUsersPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string; cursor?: string }>;
}) {
  await enterLocale(params);
  const { q, cursor } = await searchParams;
  const query = new URLSearchParams({ limit: '25' });
  if (q) query.set('query', q.slice(0, 64));
  if (cursor && /^[a-z0-9]{20,32}$/.test(cursor)) query.set('cursor', cursor);
  const [t, format, me, { users, nextCursor }] = await Promise.all([
    getTranslations('admin'),
    getFormatter(),
    getCurrentUser(),
    apiServerFetch<{ users: AdminUser[]; nextCursor: string | null }>(
      `/api/v1/admin/users?${query}`,
    ),
  ]);
  const date = (value: string | null) =>
    value ? format.dateTime(new Date(value), { dateStyle: 'medium' }) : '—';

  return (
    <div className="space-y-4">
      <form className="flex max-w-md gap-2" role="search">
        <Input
          name="q"
          defaultValue={q}
          placeholder={t('search')}
          aria-label={t('search')}
          maxLength={64}
        />
        <Button type="submit" variant="secondary" size="icon" aria-label={t('search')}>
          <Search aria-hidden />
        </Button>
      </form>
      {users.length === 0 ? (
        <EmptyState title={t('noUsers')} />
      ) : (
        <Panel>
          <Table>
            <THead>
              <tr>
                <TH>{t('user')}</TH>
                <TH>{t('role')}</TH>
                <TH>{t('state')}</TH>
                <TH className="hidden lg:table-cell">{t('createdAt')}</TH>
                <TH className="hidden lg:table-cell">{t('lastLogin')}</TH>
                <TH className="text-right">
                  <span className="sr-only">Actions</span>
                </TH>
              </tr>
            </THead>
            <TBody>
              {users.map((user) => (
                <TR key={user.id}>
                  <TD>
                    <span className="flex items-center gap-2.5">
                      <Avatar src={user.avatarUrl} name={user.name} size={28} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{user.name}</span>
                        <span className="block font-mono text-[0.6875rem] text-fg-3">
                          {user.steamId64}
                        </span>
                      </span>
                    </span>
                  </TD>
                  <TD>
                    <Badge
                      tone={
                        user.platformRole === 'ADMIN'
                          ? 'accent'
                          : user.platformRole === 'MODERATOR'
                            ? 'violet'
                            : 'neutral'
                      }
                    >
                      {t(`platformRoles.${user.platformRole}`)}
                    </Badge>
                  </TD>
                  <TD>
                    <Badge tone={user.bannedAt ? 'danger' : 'success'}>
                      {user.bannedAt ? t('banned') : t('active')}
                    </Badge>
                  </TD>
                  <TD className="hidden text-fg-2 lg:table-cell">{date(user.createdAt)}</TD>
                  <TD className="hidden text-fg-2 lg:table-cell">{date(user.lastLoginAt)}</TD>
                  <TD className="text-right">
                    <UserActions
                      userId={user.id}
                      name={user.name}
                      role={user.platformRole}
                      banned={Boolean(user.bannedAt)}
                      isSelf={user.id === me?.id}
                      permissions={me?.permissions ?? []}
                    />
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        </Panel>
      )}
      {nextCursor ? (
        <Button asChild variant="outline" size="sm">
          <Link
            href={{ pathname: '/admin/users', query: { ...(q ? { q } : {}), cursor: nextCursor } }}
          >
            {t('loadMore')}
          </Link>
        </Button>
      ) : null}
    </div>
  );
}
