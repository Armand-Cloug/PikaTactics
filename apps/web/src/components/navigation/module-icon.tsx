import {
  BookOpen,
  CalendarCheck,
  ChartLine,
  Coins,
  Flame,
  Globe,
  GraduationCap,
  LayoutDashboard,
  Map,
  Shield,
  Swords,
  Users,
  type LucideIcon,
} from 'lucide-react';
import type { ModuleKey } from '@/lib/modules';

const ICONS: Record<ModuleKey, LucideIcon> = {
  dashboard: LayoutDashboard,
  tacticalBoard: Map,
  playbook: BookOpen,
  utilityLab: Flame,
  economy: Coins,
  analytics: ChartLine,
  teams: Users,
  training: CalendarCheck,
  matches: Swords,
  community: Globe,
  academy: GraduationCap,
  admin: Shield,
};

export function ModuleIcon({ module, className }: { module: ModuleKey; className?: string }) {
  const Icon = ICONS[module];
  return <Icon className={className} aria-hidden />;
}
