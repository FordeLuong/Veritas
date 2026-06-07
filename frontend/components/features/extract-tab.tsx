'use client';

import { useState, useRef } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import { apiClient } from '@/lib/api/client';
import { Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Spinner } from '@/components/ui/spinner';
import { Upload, AlertCircle, CheckCircle } from 'lucide-react';
import type { ExtractResponse } from '@/lib/api/schemas';

export function ExtractTab() {
  const { t, mounted } = useI18n();
  const [engine, setEngine] = useState<'tesseract' | 'paddle' | 'easyocr'>('tesseract');
  const [file, setFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ExtractResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  if (!mounted) {
    return null;
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      setError(null);
      setResult(null);
    }
  };

  const handleExtract = async () => {
    if (!file) {
      setError('Please select a file');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      abortControllerRef.current = new AbortController();

      const response = await apiClient.extract(
        file,
        { ocrEngine: engine },
        abortControllerRef.current.signal
      );

      setResult(response);
      if (!response.success) {
        setError(response.error || 'Extraction failed');
      }
    } catch (err) {
      if (err instanceof Error) {
        if (err.name === 'AbortError') {
          setError('Extraction cancelled');
        } else {
          setError(err.message);
        }
      } else {
        setError('An unknown error occurred');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    abortControllerRef.current?.abort();
    setLoading(false);
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h2 className="text-2xl font-bold text-foreground">{t('extract.title')}</h2>
        <p className="text-sm text-muted-foreground mt-1">{t('extract.subtitle')}</p>
      </div>

      {/* Upload Section */}
      <Card className="p-6">
        <div className="space-y-4">
          {/* OCR Engine Selection */}
          <div>
            <label className="text-sm font-medium text-foreground mb-2 block">
              {t('extract.selectEngine')}
            </label>
            <Select value={engine} onValueChange={(value: any) => setEngine(value)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tesseract">{t('extract.tesseract')}</SelectItem>
                <SelectItem value="paddle">{t('extract.paddle')}</SelectItem>
                <SelectItem value="easyocr">{t('extract.easyocr')}</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {/* File Input */}
          <div>
            <label className="text-sm font-medium text-foreground mb-2 block">
              {t('extract.upload')}
            </label>
            <div
              className="border-2 border-dashed border-border rounded-lg p-6 text-center cursor-pointer hover:border-accent transition-colors"
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                accept=".pdf,.png,.jpg,.jpeg,.tiff,.bmp"
                onChange={handleFileChange}
                disabled={loading}
              />
              <Upload className="h-8 w-8 mx-auto mb-2 text-muted-foreground" />
              <p className="text-sm font-medium text-foreground">
                {file ? file.name : t('extract.upload')}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                PDF, PNG, JPG, TIFF, BMP
              </p>
            </div>
          </div>

          {/* Actions */}
          <div className="flex gap-3">
            <Button
              onClick={handleExtract}
              disabled={!file || loading}
              className="flex-1"
            >
              {loading ? (
                <>
                  <Spinner className="h-4 w-4 mr-2" />
                  {t('extract.processing')}
                </>
              ) : (
                t('extract.upload')
              )}
            </Button>
            {loading && (
              <Button variant="outline" onClick={handleCancel}>
                {t('common.cancel')}
              </Button>
            )}
          </div>
        </div>
      </Card>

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

      {/* Results Display */}
      {result?.success && result.data && (
        <div className="space-y-4">
          <Card className="p-6 border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950">
            <div className="flex gap-3 mb-4">
              <CheckCircle className="h-5 w-5 text-green-600 flex-shrink-0 mt-0.5" />
              <div>
                <p className="font-medium text-green-900">{t('common.success')}</p>
                <p className="text-sm text-green-800 mt-1">
                  {t('extract.processing')} completed in {result.processingTime}ms
                </p>
              </div>
            </div>
          </Card>

          {/* Document Info */}
          <Card className="p-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <p className="text-sm text-muted-foreground">{t('extract.documentType')}</p>
                <p className="text-lg font-semibold text-foreground capitalize">
                  {result.data.type}
                </p>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">{t('extract.trustScore')}</p>
                <div className="flex items-baseline gap-2">
                  <p className="text-lg font-semibold text-foreground">
                    {result.data.trustScore}%
                  </p>
                  <div className="flex-1 h-2 bg-border rounded-full overflow-hidden">
                    <div
                      className="h-full bg-accent"
                      style={{ width: `${result.data.trustScore}%` }}
                    />
                  </div>
                </div>
              </div>
              <div>
                <p className="text-sm text-muted-foreground">{t('extract.confidence')}</p>
                <p className="text-lg font-semibold text-foreground">
                  {(result.data.confidence * 100).toFixed(1)}%
                </p>
              </div>
            </div>
          </Card>

          {/* Validation Flags */}
          {result.data.validationFlags.length > 0 && (
            <Card className="p-6">
              <h3 className="font-semibold text-foreground mb-3">
                {t('extract.validationFlags')}
              </h3>
              <div className="flex flex-wrap gap-2">
                {result.data.validationFlags.map((flag, idx) => (
                  <Badge key={idx} variant="secondary">
                    {flag}
                  </Badge>
                ))}
              </div>
            </Card>
          )}

          {/* Extracted Data */}
          <Card className="p-6">
            <h3 className="font-semibold text-foreground mb-3">
              {t('extract.extractedData')}
            </h3>
            <div className="space-y-3">
              {Object.entries(result.data.extractedData).map(([key, value]) => (
                <div key={key} className="flex justify-between items-start gap-4 pb-3 border-b border-border last:border-0">
                  <span className="text-sm font-medium text-muted-foreground">{key}</span>
                  <span className="text-sm text-foreground text-right">
                    {typeof value === 'string' ? value : JSON.stringify(value)}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
