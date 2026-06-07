'use client';

import { useState, useCallback, useEffect } from 'react';
import { apiClient } from '@/lib/api/client';
import type { Media, PaginatedMediaResponse } from '@/lib/api/schemas';
import { toast } from 'sonner';

export function useMediaLibrary() {
  const [medias, setMedias] = useState<Media[]>([]);
  const [loading, setLoading] = useState(false);
  const [pagination, setPagination] = useState({
    currentPage: 1,
    limit: 12,
    totalItems: 0,
    totalPages: 0,
  });
  const [search, setSearch] = useState('');

  const fetchMedias = useCallback(async (page: number = 1, searchQuery: string = '') => {
    if (apiClient.getMode() === 'ailogy') return;
    setLoading(true);
    try {
      const response = await apiClient.getMedias({
        page,
        limit: pagination.limit,
        search: searchQuery,
      });

      setMedias(response.data);
      setPagination(response.pagination);
    } catch (error) {
      console.error('[useMediaLibrary] Fetch error:', error);
      toast.error('Failed to load document library');
    } finally {
      setLoading(false);
    }
  }, [pagination.limit]);

  // Initial fetch
  useEffect(() => {
    fetchMedias(1, search);
  }, [fetchMedias, search]);

  const refresh = useCallback(() => {
    fetchMedias(pagination.currentPage, search);
  }, [fetchMedias, pagination.currentPage, search]);

  const handleSearch = useCallback((query: string) => {
    setSearch(query);
  }, []);

  const handlePageChange = useCallback((page: number) => {
    fetchMedias(page, search);
  }, [fetchMedias, search]);

  return {
    medias,
    loading,
    pagination,
    search,
    handleSearch,
    handlePageChange,
    refresh,
  };
}
