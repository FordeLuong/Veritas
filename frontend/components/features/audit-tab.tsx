'use client';

import { useState, useEffect } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { apiClient } from '@/lib/api/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';
import { AlertCircle, RefreshCw } from 'lucide-react';
import type { MetricsResponse } from '@/lib/api/schemas';

export function AuditTab() {
  const { t, mounted } = useI18n();
  const [data, setData] = useState<MetricsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = async () => {
    try {
      setLoading(true);
      setError(null);
      const metrics = await apiClient.getMetrics();
      setData(metrics);
      if (!metrics.success) {
        setError(metrics.error || 'Failed to load metrics');
      }
    } catch (err) {
      if (err instanceof Error) {
        setError(err.message);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mounted) {
      fetchData();
    }
  }, [mounted]);

  if (!mounted) {
    return null;
  }

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'success':
        return 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200';
      case 'error':
        return 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200';
      case 'pending':
        return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-200';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-foreground">{t('audit.title')}</h2>
          <p className="text-sm text-muted-foreground mt-1">{t('audit.subtitle')}</p>
        </div>
        <Button
          onClick={fetchData}
          disabled={loading}
          variant="outline"
          size="icon"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </Button>
      </div>

      {/* Error Display */}
      {error && (
        <Card className="p-4 border-destructive/50 bg-destructive/10">
          <div className="flex gap-3">
            <AlertCircle className="h-5 w-5 text-destructive flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-medium text-destructive">{t('common.error')}</p>
              <p className="text-sm text-destructive/80 mt-1">{error}</p>
            </div>
          </div>
        </Card>
      )}

      {/* Metrics Grid */}
      {data?.metrics && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Documents Processed */}
          <Card className="p-6">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              {t('audit.documentsProcessed')}
            </p>
            <p className="text-2xl font-bold text-foreground mt-2">
              {data.metrics.documentsProcessed}
            </p>
          </Card>

          {/* Total Tokens */}
          <Card className="p-6">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              {t('audit.totalTokens')}
            </p>
            <p className="text-2xl font-bold text-foreground mt-2">
              {(data.metrics.totalTokensUsed / 1000).toFixed(1)}k
            </p>
          </Card>

          {/* Average Processing Time */}
          <Card className="p-6">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              {t('audit.avgProcessingTime')}
            </p>
            <p className="text-2xl font-bold text-foreground mt-2">
              {data.metrics.averageProcessingTime.toFixed(0)}ms
            </p>
          </Card>

          {/* Success Rate */}
          <Card className="p-6">
            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">
              {t('audit.successRate')}
            </p>
            <div className="mt-2">
              <p className="text-2xl font-bold text-foreground">
                {data.metrics.successRate.toFixed(1)}%
              </p>
              <div className="w-full h-2 bg-border rounded-full overflow-hidden mt-2">
                <div
                  className="h-full bg-accent"
                  style={{ width: `${data.metrics.successRate}%` }}
                />
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Common Document Types */}
      {data?.metrics?.commonDocumentTypes && (
        <Card className="p-6">
          <h3 className="font-semibold text-foreground mb-4">{t('audit.commonTypes')}</h3>
          <div className="space-y-3">
            {Object.entries(data.metrics.commonDocumentTypes)
              .sort(([, a], [, b]) => b - a)
              .map(([type, count]) => (
                <div key={type} className="flex items-center justify-between">
                  <span className="text-sm font-medium text-foreground capitalize">
                    {type}
                  </span>
                  <span className="text-sm font-semibold text-accent">{count}</span>
                </div>
              ))}
          </div>
        </Card>
      )}

      {/* Recent Logs */}
      {data?.recentLogs && (
        <Card className="p-6">
          <h3 className="font-semibold text-foreground mb-4">{t('audit.recentLogs')}</h3>
          {data.recentLogs.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('audit.noLogs')}</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="text-left font-medium text-muted-foreground py-2 px-2">
                      {t('audit.action')}
                    </th>
                    <th className="text-left font-medium text-muted-foreground py-2 px-2">
                      {t('audit.timestamp')}
                    </th>
                    <th className="text-left font-medium text-muted-foreground py-2 px-2">
                      {t('audit.status')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentLogs.map((log) => (
                    <tr key={log.id} className="border-b border-border/50 hover:bg-card/50">
                      <td className="py-2 px-2 text-foreground">{log.action}</td>
                      <td className="py-2 px-2 text-muted-foreground text-xs">
                        {new Date(log.timestamp).toLocaleString()}
                      </td>
                      <td className="py-2 px-2">
                        <Badge className={getStatusColor(log.status)}>
                          {log.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Loading State */}
      {loading && !data && (
        <div className="flex items-center justify-center py-12">
          <Spinner className="h-8 w-8" />
        </div>
      )}
    </div>
  );
}
