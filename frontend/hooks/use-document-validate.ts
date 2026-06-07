'use client';

import { useState } from 'react';

interface ValidationFlag {
  rule: string;
  severity: 'error' | 'warning' | 'info';
  field: string;
  message: string;
}

interface ValidationResult {
  isValid: boolean;
  trustScore: number;
  flags: ValidationFlag[];
  summary: string;
}

export function useDocumentValidate() {
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);

  const validate = async (
    documentType: string,
    extractedData: Record<string, any>,
    minConfidence: number = 0.5,
    docName: string = 'document',
    engine: string = 'easyocr',
    inferenceTime: number = 0
  ): Promise<ValidationResult | null> => {
    setValidating(true);
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('accessToken') : null;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const response = await fetch(`${process.env.NEXT_PUBLIC_API_URL}/bff/predict/validate`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          document_type: documentType,
          extracted_data: extractedData,
          min_confidence: minConfidence,
          doc_name: docName,
          engine,
          inference_time: inferenceTime,
        }),
      });

      if (!response.ok) {
        const preview = await response.clone().text().catch(() => '');
        console.error('[DocumentValidate] HTTP error', {
          status: response.status,
          statusText: response.statusText,
          hasToken: !!token,
          bodyPreview: preview.slice(0, 300),
        });
      }

      const data = await response.json();

      if (data.status === 'success' && data.validation) {
        const result: ValidationResult = {
          isValid: data.validation.is_valid,
          trustScore: data.validation.trust_score,
          flags: data.validation.flags || [],
          summary: data.validation.summary || '',
        };
        setValidationResult(result);
        return result;
      }

      return null;
    } catch (error) {
      console.error('Validation error:', error);
      return null;
    } finally {
      setValidating(false);
    }
  };

  return {
    validate,
    validating,
    validationResult,
  };
}
