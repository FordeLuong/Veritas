'use client';

import { useState, useCallback } from 'react';
import { apiClient } from '@/lib/api/client';

export interface ExtractedDocument {
  id: string;
  name: string;
  extractedText: string;
  confidence: number;
  documentType: string;
  metadata: Record<string, any>;
  uploadedAt: Date;
}

export interface ExtractOptions {
  ocrEngine?: string;
  refine?: boolean;
  preprocess?: boolean;
  use_blur?: boolean;
  blur_kernel?: number;
  use_adaptive?: boolean;
  adaptive_block_size?: number;
  adaptive_c?: number;
  use_invert?: boolean;
  custom_refine_prompt?: string;
  custom_fallback_prompt?: string;
}

export function useDocumentExtract(options: ExtractOptions = {}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const extract = useCallback(
    async (file: File, overrideOptions?: ExtractOptions): Promise<ExtractedDocument | null> => {
      setLoading(true);
      setError(null);

      try {
        const finalOptions = { ...options, ...overrideOptions };
        const response = await apiClient.extract(file, finalOptions);

        // BFF returns results in a 'data' property (ExtractResponse schema)
        const root = response as any;
        const data = root.data || root;
        const extractedData = data.extractedData || data.extracted_data || (data.metadata?.extractedData) || data;

        const doc: ExtractedDocument = {
          id: data.predictionId || root.predictionId || data.id || Date.now().toString(),
          name: file.name,
          extractedText: data.rawText || data.raw_text || extractedData.rawText || extractedData.raw_text || '',
          confidence: data.confidence || data.overall_confidence || extractedData.confidence || 0,
          documentType: data.type || data.document_type || extractedData.type || 'unknown',
          metadata: {
            ...extractedData,
            extractedData: extractedData, // Ensure both patterns work
            mediaId: data.mediaId,
            predictionId: data.predictionId,
            mediaUrl: data.mediaUrl
          },
          uploadedAt: new Date(),
        };

        return doc;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Unknown error occurred';
        setError(errorMsg);
        console.error('[useDocumentExtract]', errorMsg);
        return null;
      } finally {
        setLoading(false);
      }
    },
    [options]
  );

  return { extract, loading, error };
}
