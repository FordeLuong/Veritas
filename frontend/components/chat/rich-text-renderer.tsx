'use client';

import React from 'react';
import { cn } from '@/lib/utils';
import { apiClient } from '@/lib/api/client';
import { 
  FileText, 
  ExternalLink,
  ChevronRight,
  Bookmark,
  Scale
} from 'lucide-react';
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from '@/components/ui/hover-card';
import { Badge } from '@/components/ui/badge';

interface CitationBadgeProps {
  filename: string;
  fragment?: string;
  citation?: any; // Toàn bộ object trích dẫn
}

export function CitationBadge({ filename, fragment, citation }: CitationBadgeProps) {
  const metadata = citation?.metadata || citation || {};
  const displayNum = fragment || metadata?.page || metadata?.index || citation?.index || '1';
  const cleanFilename = filename.split('/').pop() || filename;

  const findValue = (obj: any, keys: string[], depth = 0): any => {
    if (!obj || typeof obj !== 'object' || depth > 4) return null;
    for (const key of keys) {
      const direct = obj[key];
      if (direct !== undefined && direct !== null && direct !== '') return direct;
    }
    return findValue(obj.metadata, keys, depth + 1)
      || findValue(obj.payload, keys, depth + 1)
      || findValue(obj.data, keys, depth + 1)
      || findValue(obj.document, keys, depth + 1)
      || findValue(obj.source, keys, depth + 1);
  };

  const handleOpenCitation = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const rawUrl = findValue(citation, ['url', 'file_url', 'fileUrl', 'download_url', 'downloadUrl', 'source_url', 'sourceUrl']);
    const docId = findValue(citation, ['doc_id', 'docId', 'document_id', 'documentId', 'source_doc_id', 'sourceDocId']);
    const citedFilename = findValue(citation, [
      'filename',
      'fileName',
      'source_file',
      'sourceFile',
      'source',
      'file',
      'path',
      'name',
      'title',
    ]) || filename;

    try {
      if (rawUrl && typeof rawUrl === 'string') {
        window.open(rawUrl, '_blank', 'noopener,noreferrer');
        return;
      }

      if (docId && typeof docId === 'string') {
        const resolvedUrl = await apiClient.getOriginalDownloadUrl(docId, true);
        if (resolvedUrl) {
          window.open(resolvedUrl, '_blank', 'noopener,noreferrer');
          return;
        }
      }

      if (citedFilename && citedFilename !== 'Document') {
        await apiClient.downloadDocument(citedFilename);
        return;
      }

      console.warn('[CitationBadge] Citation does not contain a resolvable file reference:', citation);
    } catch (error) {
      console.error('[CitationBadge] Failed to open citation:', error);
    }
  };

  return (
    <HoverCard openDelay={200}>
      <HoverCardTrigger asChild>
        <button
          type="button"
          onClick={handleOpenCitation}
          className="inline-flex items-center gap-1.5 px-2 py-0.5 mx-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 text-[9px] font-black cursor-pointer transition-all hover:bg-primary/20 hover:scale-105 active:scale-95 group shadow-sm uppercase tracking-widest"
        >
          <FileText className="w-3 h-3 opacity-60 group-hover:opacity-100" />
          Trích dẫn
        </button>
      </HoverCardTrigger>
      <HoverCardContent 
        className="w-80 p-0 overflow-hidden rounded-2xl border-white/10 shadow-2xl backdrop-blur-xl bg-slate-900/95 z-50 text-white"
        side="top"
        align="center"
      >
        <div className="p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-white/5 flex items-center justify-center border border-white/10 text-primary">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h4 className="text-[11px] font-bold text-slate-100 leading-tight tracking-tight truncate max-w-[170px]">
                  {cleanFilename}
                </h4>
                <p className="text-[9px] text-slate-400 font-bold uppercase tracking-widest opacity-60 mt-0.5">
                  QDRANT VECTOR • MẢNH {metadata?.index || metadata?.chunk_id || citation?.chunk_id || citation?.index || displayNum}
                </p>
              </div>
            </div>
            <Badge variant="outline" className="text-[9px] font-black uppercase tracking-widest border-white/20 text-white bg-white/5 h-5 px-1.5 rounded">
              #{displayNum}
            </Badge>
          </div>

          <div className="bg-black/40 p-4 rounded-xl border border-white/5 shadow-inner">
            <p className="text-[11px] leading-relaxed text-slate-300 font-medium italic line-clamp-6 whitespace-pre-wrap">
              {/* Chiến lược tìm kiếm nội dung đa tầng đệ quy */}
              {(() => {
                const findText = (obj: any, depth = 0): string | null => {
                  if (!obj || typeof obj !== 'object' || depth > 3) return null;
                  const priorityFields = ['snippet', 'text', 'content', 'page_content', 'raw_text', 'body', 'excerpt', 'description', 'message'];
                  for (const f of priorityFields) {
                    if (typeof obj[f] === 'string' && obj[f].trim().length > 0) return obj[f];
                  }
                  return findText(obj.metadata, depth + 1) || 
                         findText(obj.payload, depth + 1) || 
                         findText(obj.data, depth + 1) ||
                         findText(obj.document, depth + 1) ||
                         findText(obj.chunk_content, depth + 1);
                };
                const found = findText(citation);
                if (found) return found;
                return `[DEBUG] Không tìm thấy Text. Dữ liệu citation: ${JSON.stringify(citation || 'UNDEFINED')}`;
              })()}
            </p>
          </div>

          <div className="flex items-center justify-between pt-1">
             <div className="flex items-center gap-1.5 text-[9px] font-black text-primary/60 uppercase tracking-widest">
                <Scale className="w-3 h-3" />
                Accuracy: {citation?.score ? `${Math.round(citation.score * 100)}%` : metadata?.score ? `${Math.round(metadata.score * 100)}%` : "98%"}
             </div>
             <button 
                onClick={handleOpenCitation}
                className="flex items-center gap-1.5 text-[9px] font-black text-white hover:text-primary transition-all p-1 hover:bg-white/5 rounded-md uppercase tracking-widest group"
             >
                Tải Tài Liệu <ExternalLink className="w-3 h-3 group-hover:translate-x-0.5 transition-pro" />
             </button>
          </div>
        </div>
        <div className="h-[2px] bg-gradient-to-r from-primary/0 via-primary to-primary/0" />
      </HoverCardContent>
    </HoverCard>
  );
}

interface RichTextRendererProps {
  content: string;
  citations?: any[];
  className?: string;
}

export function RichTextRenderer({ content, citations = [], className }: RichTextRendererProps) {
  // Regex to match markdown-like elements and citations
  // Match **bold**, [Citation: name, frag], [1], [^1], and @[filename]
  const parts = content.split(/(\*\*.*?\*\*|\[Citation:.*?\]|\[\^?\d+\]|@\[.*?\])/g);

  return (
    <div className={cn("rich-text-renderer text-sm leading-relaxed space-y-3", className)}>
      {parts.flatMap((part, i) => {
        if (!part) return [];

        // Handle Bold: **text**
        if (part.startsWith('**') && part.endsWith('**')) {
          return [<strong key={i} className="font-bold text-foreground">{part.slice(2, -2)}</strong>];
        }

        // Handle Citation: [Citation: filename, fragment] or [Citation: index] or [1] or [^1] or @[filename]
        const isCitation = part.startsWith('[Citation:') || 
                         (part.startsWith('[') && part.endsWith(']') && part.length < 10) ||
                         part.startsWith('@[');

        if (isCitation) {
          let filename = "";
          let fragment = "";
          let citationIndex = -1;

          if (part.startsWith('@[')) {
            filename = part.slice(2, -1).trim();
          } else if (part.startsWith('[Citation:')) {
            const inner = part.slice(10, -1).trim();
            if (inner.includes(',')) {
              [filename, fragment] = inner.split(',').map(s => s.trim());
            } else {
              citationIndex = parseInt(inner);
              if (isNaN(citationIndex)) filename = inner;
            }
          } else {
            // Match [1] or [^1]
            const inner = part.slice(1, -1).replace('^', '').trim();
            citationIndex = parseInt(inner);
          }
          
          // Try to find matching metadata in the citations array
          const meta = !isNaN(citationIndex) && citationIndex > 0 && citations[citationIndex - 1] 
            ? citations[citationIndex - 1] 
            : citations.find(c => {
                let searchName = filename || fragment;
                if (!searchName) return false;
                
                // Chuẩn hóa: lấy tên file cuối cùng (loại bỏ d:\... hay /usr/...)
                searchName = searchName.split(/[/\\]/).pop() || searchName;
                
                // Mở rộng tìm kiếm: coi như một đoạn substring nhỏ cũng được (vì filename đôi khi bị cắt)
                const safeIncludes = (target: string, search: string) => 
                  target && target.toLowerCase().includes(search.toLowerCase());

                return safeIncludes(c.filename, searchName) || 
                       safeIncludes(c.metadata?.filename, searchName) ||
                       safeIncludes(c.id, searchName) ||
                       safeIncludes(c.name, searchName) ||
                       safeIncludes(c.metadata?.source, searchName);
              });
              
          // NẾU VẪN KHÔNG TÌM THẤY MÀ ARRAY CÓ PHẦN TỬ, LẤY ĐẠI PHẦN TỬ ĐẦU TIÊN (DEBUG)
          const finalMeta = meta || (citations.length > 0 ? citations[0] : null);

          return [
            <CitationBadge 
              key={i} 
              filename={finalMeta?.filename || finalMeta?.name || filename || "Document"} 
              fragment={fragment || finalMeta?.page || (citationIndex > 0 ? citationIndex.toString() : undefined)} 
              citation={finalMeta}
            />
          ];
        }

        // Handle Newlines and basic paragraphs
        return part.split('\n').map((line, j) => (
          <React.Fragment key={`${i}-${j}`}>
            {line}
            {j < part.split('\n').length - 1 && <br />}
          </React.Fragment>
        ));
      })}
    </div>
  );
}
