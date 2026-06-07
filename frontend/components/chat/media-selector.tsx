'use client';

import { useState } from 'react';
import { useMediaLibrary } from '@/hooks/use-media-library';
import { 
  Dialog, 
  DialogContent, 
  DialogHeader, 
  DialogTitle,
  DialogDescription
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { 
  Search, 
  FileText, 
  Image as ImageIcon, 
  Loader2, 
  Calendar,
  ChevronLeft,
  ChevronRight,
  Database
} from 'lucide-react';
import { format } from 'date-fns';
import { cn } from '@/lib/utils';

interface MediaSelectorProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (media: any) => void;
}

export default function MediaSelector({ isOpen, onClose, onSelect }: MediaSelectorProps) {
  const { 
    medias, 
    loading, 
    pagination, 
    search, 
    handleSearch, 
    handlePageChange 
  } = useMediaLibrary();

  const [localSearch, setLocalSearch] = useState(search);

  const onSubmitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    handleSearch(localSearch);
  };

  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="max-w-4xl max-h-[85vh] overflow-hidden flex flex-col bg-background border-border shadow-2xl">
        <DialogHeader className="px-1">
          <div className="flex items-center gap-2 mb-1">
            <div className="p-2 bg-primary/10 rounded-lg">
              <Database className="w-5 h-5 text-primary" />
            </div>
            <div>
              <DialogTitle className="text-xl font-bold tracking-tight">Document Library</DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                Select a previously processed document to start chatting.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="flex flex-col gap-4 mt-4 flex-1 overflow-hidden">
          {/* Search Bar */}
          <form onSubmit={onSubmitSearch} className="relative group">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
            <Input
              value={localSearch}
              onChange={(e) => setLocalSearch(e.target.value)}
              placeholder="Search documents by name..."
              className="pl-10 h-11 bg-secondary/50 border-border focus-visible:ring-primary transition-all rounded-xl"
            />
          </form>

          {/* Media Grid */}
          <div className="flex-1 overflow-y-auto pr-1 custom-scrollbar">
            {loading ? (
              <div className="h-64 flex flex-col items-center justify-center gap-3 text-muted-foreground">
                <Loader2 className="w-8 h-8 animate-spin text-primary" />
                <p className="text-sm animate-pulse">Loading your documents...</p>
              </div>
            ) : medias.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 p-1">
                {medias.map((media) => (
                  <button
                    key={media.id}
                    onClick={() => onSelect(media)}
                    className="flex flex-col items-start p-4 rounded-xl border border-border bg-card hover:bg-secondary/80 hover:border-primary/30 hover:shadow-lg transition-all text-left group"
                  >
                    <div className="flex items-start justify-between w-full mb-3">
                      <div className="p-2 bg-secondary rounded-lg group-hover:bg-primary/10 transition-colors">
                        {media.type?.includes('image') ? (
                          <ImageIcon className="w-5 h-5 text-muted-foreground group-hover:text-primary" />
                        ) : (
                          <FileText className="w-5 h-5 text-muted-foreground group-hover:text-primary" />
                        )}
                      </div>
                      {media.vectorPointIds?.length && media.vectorPointIds.length > 0 && (
                         <div className="px-2 py-0.5 bg-green-500/10 text-green-500 text-[10px] font-bold rounded-full uppercase tracking-wider">
                           Ready
                         </div>
                      )}
                    </div>
                    
                    <h3 className="font-semibold text-sm line-clamp-1 mb-1 group-hover:text-primary transition-colors">
                      {media.name}
                    </h3>
                    
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Calendar className="w-3 h-3" />
                      <span>{format(new Date(media.createdAt), 'MMM d, yyyy')}</span>
                    </div>

                    <div className="mt-3 w-full h-[1px] bg-border group-hover:bg-primary/20 transition-colors" />
                    <div className="mt-2 text-[10px] text-muted-foreground uppercase tracking-widest font-bold opacity-0 group-hover:opacity-100 transition-all flex items-center gap-1 justify-end w-full">
                      Select Document <ChevronRight className="w-3 h-3" />
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="h-64 flex flex-col items-center justify-center text-center gap-4 text-muted-foreground bg-secondary/20 rounded-2xl border border-dashed border-border p-8">
                <div className="p-4 bg-background rounded-full shadow-inner">
                  <Database className="w-12 h-12 text-muted-foreground/30" />
                </div>
                <div>
                  <h4 className="font-semibold text-foreground">No documents found</h4>
                  <p className="text-xs max-w-[200px] mx-auto mt-1">
                    Your library is currently empty. Upload a new document to get started.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Pagination */}
          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between pt-4 border-t border-border mt-auto px-1 pb-1">
              <span className="text-xs text-muted-foreground">
                Showing <span className="font-medium text-foreground">{medias.length}</span> of <span className="font-medium text-foreground">{pagination.totalItems}</span> documents
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.currentPage === 1 || loading}
                  onClick={() => handlePageChange(pagination.currentPage - 1)}
                  className="h-8 w-8 p-0 rounded-lg"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>
                <div className="flex items-center gap-1">
                  <span className="text-xs font-medium px-2 py-1 bg-secondary rounded-md min-w-[32px] text-center">
                    {pagination.currentPage}
                  </span>
                  <span className="text-xs text-muted-foreground">/</span>
                  <span className="text-xs text-muted-foreground px-1">{pagination.totalPages}</span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagination.currentPage === pagination.totalPages || loading}
                  onClick={() => handlePageChange(pagination.currentPage + 1)}
                  className="h-8 w-8 p-0 rounded-lg"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
