import { idSchema } from '@pika-tactics/validation';
import { notFound } from 'next/navigation';
import { RuleSetAdmin } from '@/features/admin/economy/rule-set-admin';
import { enterLocale } from '@/i18n/locale';
import { ApiRequestError, apiServerFetch, getCurrentUser } from '@/lib/api-server';
import type { AdminRuleSetDetail } from '@/lib/api-types';

export default async function AdminRuleSetPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  await enterLocale(params);
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user?.permissions.includes('admin.referential.manage')) notFound();
  if (!idSchema.safeParse(id).success) notFound();
  let ruleSet: AdminRuleSetDetail;
  try {
    ruleSet = await apiServerFetch<AdminRuleSetDetail>(
      `/api/v1/admin/economy/rule-sets/${encodeURIComponent(id)}`,
    );
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) notFound();
    throw error;
  }
  return <RuleSetAdmin initial={ruleSet} />;
}
