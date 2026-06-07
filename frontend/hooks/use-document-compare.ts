'use client';

import { useState, useCallback } from 'react';
import { apiClient } from '@/lib/api/client';

interface CompareResult {
  rawTextA: string;
  rawTextB: string;
  diffHtml: string;
  similarity: number;
}

export function useDocumentCompare() {
  const [comparing, setComparing] = useState(false);
  const [compareResult, setCompareResult] = useState<CompareResult | null>(null);

  const compare = useCallback(async (
    fileA: File,
    fileB: File
  ): Promise<CompareResult | null> => {
    setComparing(true);
    try {
      const data = await apiClient.compare(fileA, fileB);

      const result: CompareResult = {
        rawTextA: (data as any).raw_text_a || '',
        rawTextB: (data as any).raw_text_b || '',
        diffHtml: (data as any).diff_html || '',
        similarity: (data as any).similarity || 0,
      };
      setCompareResult(result);
      return result;
    } catch (error) {
      console.error('Compare error:', error);
      return null;
    } finally {
      setComparing(false);
    }
  }, []);

  return {
    compare,
    comparing,
    compareResult,
  };
}
