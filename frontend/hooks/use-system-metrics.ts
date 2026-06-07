'use client';

import { useState, useEffect, useCallback } from 'react';
import { apiClient } from '@/lib/api/client';

export interface SystemLog {
  timestamp: string;
  level: string;
  message: string;
  service: string;
}

export interface Metrics {
  uptime: number;
  totalRequests: number;
  successRate: number;
  avgLatency: number;
  logs: SystemLog[];
}

import { useAuth } from '@/lib/auth/context';

export function useSystemMetrics() {
  const { isLoggedIn, isLoading: authLoading } = useAuth();
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchMetrics = useCallback(async () => {
    // Only fetch if authenticated
    if (!isLoggedIn) return;

    setLoading(true);
    try {
      const data = await apiClient.getMetrics();
      // Adjust standard metrics structure if needed based on AI Service response
      setMetrics({
        uptime: (data as any).uptime || 0,
        totalRequests: (data as any).total_requests || (data as any).processed_count || 0,
        successRate: (data as any).success_rate || 100,
        avgLatency: (data as any).avg_latency || 0,
        logs: (data as any).logs || [],
      });
    } catch (error) {
       // Silently fail if not authorized yet
       const message = error instanceof Error ? error.message : String(error);
       if (
         message.includes('Token is not provided') ||
         message.includes('Session expired') ||
         message.includes('Unauthorized') ||
         message.includes('Veritas BFF Offline') ||
         message.includes('Network unreachable')
       ) {
         return;
       }
       console.error('Metrics error:', error);
    } finally {
      setLoading(false);
    }
  }, [isLoggedIn]);

  useEffect(() => {
    if (!isLoggedIn || authLoading) return;

    fetchMetrics();
    const interval = setInterval(fetchMetrics, 30000);
    return () => clearInterval(interval);
  }, [fetchMetrics, isLoggedIn, authLoading]);

  return {
    metrics,
    loading,
    refetch: fetchMetrics,
  };
}
