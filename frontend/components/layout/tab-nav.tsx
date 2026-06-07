'use client';

import { useI18n } from '@/hooks/use-i18n';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FileText, MessageSquare, GitCompare, BarChart3 } from 'lucide-react';

export type TabValue = 'extract' | 'chat' | 'compare' | 'audit';

interface TabNavProps {
  value: TabValue;
  onChange: (value: TabValue) => void;
}

export function TabNav({ value, onChange }: TabNavProps) {
  const { t, mounted } = useI18n();

  if (!mounted) {
    return null;
  }

  const tabs: Array<{ value: TabValue; label: string; icon: React.ReactNode }> = [
    {
      value: 'extract',
      label: t('nav.extract'),
      icon: <FileText className="h-4 w-4" />,
    },
    {
      value: 'chat',
      label: t('nav.chat'),
      icon: <MessageSquare className="h-4 w-4" />,
    },
    {
      value: 'compare',
      label: t('nav.compare'),
      icon: <GitCompare className="h-4 w-4" />,
    },
    {
      value: 'audit',
      label: t('nav.audit'),
      icon: <BarChart3 className="h-4 w-4" />,
    },
  ];

  return (
    <Tabs value={value} onValueChange={(v) => onChange(v as TabValue)}>
      <TabsList className="grid w-full grid-cols-4 gap-2">
        {tabs.map((tab) => (
          <TabsTrigger key={tab.value} value={tab.value} className="flex gap-2">
            {tab.icon}
            <span className="hidden sm:inline">{tab.label}</span>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
