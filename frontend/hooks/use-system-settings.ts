'use client';

import { useState, useEffect } from 'react';
import { apiClient } from '@/lib/api/client';
import { useAuth } from '@/lib/auth/context';

interface OCREngine {
  id: string;
  label: string;
}

interface PreprocessingDefaults {
  useBlur: boolean;
  blurKernel: number;
  useAdaptive: boolean;
  useInvert: boolean;
}

interface VLMDefaults {
  refinePrompt: string;
  fallbackPrompt: string;
  temperature: number;
  topP: number;
}

interface SystemSettings {
  ocrEngines: OCREngine[];
  preprocessingDefaults: PreprocessingDefaults;
  vlmDefaults: VLMDefaults;
}

export function useSystemSettings() {
  const { isLoggedIn, isLoading: authLoading } = useAuth();
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const fetchSettings = async () => {
      const currentMode = apiClient.getMode();
      
      // STRICT MODE: If in AILOGY mode, provide minimal context (AILOGY is zero-config)
      if (currentMode === 'ailogy') {
        setSettings({
          ocrEngines: [
            { id: "ailogy", label: "AILOGY Production" }
          ],
          preprocessingDefaults: {} as any, // Not used in AILOGY
          vlmDefaults: {} as any,          // Not used in AILOGY
        });
        setLoading(false);
        return;
      }

      if (!isLoggedIn || authLoading) {
        setSettings(getDefaultVeritasSettings());
        setLoading(false);
        return;
      }

      try {
        setLoading(true);
        const data = await apiClient.request<any>('/bff/predict/settings');

        if (data.status === 'success') {
          setSettings({
            ocrEngines: data.ocr_engines || [
              { id: "hybrid", label: "Veritas Hybrid" },
              { id: "easyocr", label: "EasyOCR (Baseline)" }
            ],
            preprocessingDefaults: data.preprocessing_defaults || {
              useBlur: false,
              blurKernel: 3,
              useAdaptive: true,
              useInvert: false
            },
            vlmDefaults: data.vlm_defaults || {
              refinePrompt: "",
              fallbackPrompt: "",
              temperature: 0.2,
              topP: 0.95
            },
          });
          setError(null);
        } else {
          throw new Error('API returned failure status');
        }
      } catch (err: any) {
        const message = err instanceof Error ? err.message : String(err);
        if (
          message.includes('Token is not provided') ||
          message.includes('Session expired') ||
          message.includes('Unauthorized') ||
          message.includes('Veritas BFF Offline') ||
          message.includes('Network unreachable')
        ) {
          setError(null);
        } else {
          console.error('Settings error:', err);
          setError(message || 'Failed to fetch system settings');
        }
        // Provide fallback even on error to keep UI interactive
        setSettings(getDefaultVeritasSettings());
      } finally {
        setLoading(false);
      }
    };

    fetchSettings();
  }, [isLoggedIn, authLoading]);

  return {
    settings,
    loading,
    error,
  };
}

function getDefaultVeritasSettings(): SystemSettings {
  return {
    ocrEngines: [
      { id: "hybrid", label: "Veritas Hybrid" },
      { id: "easyocr", label: "EasyOCR (Baseline)" }
    ],
    preprocessingDefaults: {
      useBlur: false,
      blurKernel: 3,
      useAdaptive: true,
      useInvert: false
    },
    vlmDefaults: {
      refinePrompt: "",
      fallbackPrompt: "",
      temperature: 0.2,
      topP: 0.95
    },
  };
}
