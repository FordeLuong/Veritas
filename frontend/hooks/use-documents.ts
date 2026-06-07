'use client';

import { useState, useCallback, useMemo } from 'react';
import type { ExtractedDocument } from './use-document-extract';

export function useDocuments() {
  const [documents, setDocuments] = useState<ExtractedDocument[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);

  const selectedDocument = useMemo(
    () => documents.find((doc) => doc.id === selectedDocId) || null,
    [documents, selectedDocId]
  );

  const addDocument = useCallback((doc: ExtractedDocument) => {
    setDocuments((prev) => {
      const exists = prev.find((d) => d.id === doc.id);
      if (exists) {
        return prev.map((d) => (d.id === doc.id ? { ...d, ...doc } : d));
      }
      return [doc, ...prev];
    });
    setSelectedDocId(doc.id);
  }, []);

  const removeDocument = useCallback((docId: string) => {
    setDocuments((prev) => prev.filter((doc) => doc.id !== docId));
    
    // If removed doc was selected, select the first available
    if (selectedDocId === docId) {
      const remaining = documents.filter((doc) => doc.id !== docId);
      setSelectedDocId(remaining.length > 0 ? remaining[0].id : null);
    }
  }, [documents, selectedDocId]);

  const updateDocument = useCallback((docId: string, updates: Partial<ExtractedDocument>) => {
    setDocuments((prev) =>
      prev.map((doc) =>
        doc.id === docId ? { ...doc, ...updates } : doc
      )
    );
  }, []);

  const selectDocument = useCallback((docId: string | null) => {
    setSelectedDocId(docId);
  }, []);

  const clearAll = useCallback(() => {
    setDocuments([]);
    setSelectedDocId(null);
  }, []);

  return {
    documents,
    selectedDocument,
    selectedDocId,
    addDocument,
    removeDocument,
    updateDocument,
    selectDocument,
    clearAll,
    hasDocuments: documents.length > 0,
  };
}
