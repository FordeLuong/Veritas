'use client';

import React, { useState } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { apiClient } from '@/lib/api/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';
import { AlertCircle, CheckCircle } from 'lucide-react';
import type { CompareResponse } from '@/lib/api/schemas';

export function CompareTab() {
  const { t, mounted } = useI18n();
  const [doc1, setDoc1] = useState('');
  const [doc2, setDoc2] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<CompareResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortControllerRef = React.useRef<AbortController | null>(null);

  if (!mounted) {
    return null;
  }

  const handleCompare = async () => {
    if (!doc1.trim() || !doc2.trim()) {
      setError('Please provide content for both documents');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      abortControllerRef.current = new AbortController();

      const fileA = new File([doc1], "doc1.txt", { type: "text/plain" });
      const fileB = new File([doc2], "doc2.txt", { type: "text/plain" });
      
      const response = await apiClient.compare(
        fileA,
        fileB,
        abortControllerRef.current.signal
      );

      setResult(response);
      if (!response.success) {
        setError(response.error || 'Comparison failed');
      }
    } catch (err) {
      if (err instanceof Error) {
        if (err.name !== 'AbortError') {
          setError(err.message);
        }
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
    setLoading(false);
  };

  const getSeverityColor = (severity: string) => {
    switch (severity) {
      case 'high':
        return 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200';
      case 'medium':
        return 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-200';
      case 'low':
        return 'bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200';
      default:
        return 'bg-gray-100 text-gray-800 dark:bg-gray-900 dark:text-gray-200';
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-foreground">{t('compare.title')}</h2>
        <p className="text-sm text-muted-foreground mt-1">{t('compare.subtitle')}</p>
      </div>

      {/* Documents Input */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Document 1 */}
        <Card className="p-4">
          <label className="text-sm font-medium text-foreground mb-2 block">
            {t('compare.doc1')}
          </label>
          <Textarea
            placeholder="Paste document 1 content..."
            value={doc1}
            onChange={(e) => setDoc1(e.target.value)}
            className="min-h-40 resize-none text-sm"
            disabled={loading}
          />
        </Card>

        {/* Document 2 */}
        <Card className="p-4">
          <label className="text-sm font-medium text-foreground mb-2 block">
            {t('compare.doc2')}
          </label>
          <Textarea
            placeholder="Paste document 2 content..."
            value={doc2}
            onChange={(e) => setDoc2(e.target.value)}
            className="min-h-40 resize-none text-sm"
            disabled={loading}
          />
        </Card>
      </div>

      {/* Actions */}
      <div className="flex gap-2">
        <Button
          onClick={handleCompare}
          disabled={!doc1.trim() || !doc2.trim() || loading}
          className="flex-1"
        >
          {loading ? (
            <>
              <Spinner className="h-4 w-4 mr-2" />
              {t('compare.comparing')}
            </>
          ) : (
            t('compare.compare')
          )}
        </Button>
        {loading && (
          <Button variant="outline" onClick={handleCancel}>
            {t('common.cancel')}
          </Button>
        )}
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

      {/* Results */}
      {result?.success && result.result && (
        <div className="space-y-4">
          <Card className="p-6 border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950">
            <div className="flex gap-3 mb-4">
              <CheckCircle className="h-5 w-5 text-green-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-green-900">{t('common.success')}</p>
                <p className="text-sm text-green-800 mt-1">
                  {t('compare.similarities')}: {result.result.similarityScore}%
                </p>
              </div>
            </div>
          </Card>

          {/* Similarity Score */}
          <Card className="p-6">
            <div className="flex items-center justify-between mb-4">
              <p className="font-semibold text-foreground">{t('compare.similarityScore')}</p>
              <span className="text-2xl font-bold text-accent">{result.result.similarityScore}%</span>
            </div>
            <div className="w-full h-3 bg-border rounded-full overflow-hidden">
              <div
                className="h-full bg-accent"
                style={{ width: `${result.result.similarityScore}%` }}
              />
            </div>
          </Card>

          {/* Differences */}
          {result.result.differences.length > 0 && (
            <Card className="p-6">
              <h3 className="font-semibold text-foreground mb-4">{t('compare.differences')}</h3>
              <div className="space-y-4">
                {result.result.differences.map((diff, idx) => (
                  <div key={idx} className="border border-border rounded-lg p-4">
                    <div className="flex items-start justify-between mb-3">
                      <p className="font-medium text-foreground">{diff.field}</p>
                      <Badge className={getSeverityColor(diff.severity)}>
                        {diff.severity === 'high'
                          ? t('compare.high')
                          : diff.severity === 'medium'
                          ? t('compare.medium')
                          : t('compare.low')}
                      </Badge>
                    </div>
                    <div className="grid grid-cols-2 gap-4 text-sm">
                      <div>
                        <p className="text-muted-foreground text-xs mb-1">{t('compare.doc1')}</p>
                        <p className="text-foreground bg-card p-2 rounded">
                          {typeof diff.value1 === 'string'
                            ? diff.value1
                            : JSON.stringify(diff.value1)}
                        </p>
                      </div>
                      <div>
                        <p className="text-muted-foreground text-xs mb-1">{t('compare.doc2')}</p>
                        <p className="text-foreground bg-card p-2 rounded">
                          {typeof diff.value2 === 'string'
                            ? diff.value2
                            : JSON.stringify(diff.value2)}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </Card>
          )}

          {/* HTML Diff */}
          {result.result.htmlDiff && (
            <Card className="p-6">
              <h3 className="font-semibold text-foreground mb-4">HTML Diff</h3>
              <div
                className="text-sm text-foreground bg-card p-4 rounded border border-border overflow-x-auto"
                dangerouslySetInnerHTML={{ __html: result.result.htmlDiff }}
              />
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
