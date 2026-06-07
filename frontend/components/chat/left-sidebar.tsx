'use client';

import { useState } from 'react';
import { useI18n } from '@/hooks/use-i18n';
import {
  FileText, Zap, BarChart3, Settings2, Plus,
  ChevronDown, ChevronRight, MessageSquare,
  Search, LogOut, ChevronLeft, LayoutGrid, Calendar, Workflow, Target
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useAuth } from '@/lib/auth/context';

interface ToolSection {
  id: string;
  label: string;
  icon: React.ReactNode;
  tools: Array<{
    id: string;
    name: string;
    description: string;
    action: () => void;
    badge?: string;
    icon?: React.ReactNode;
  }>;
}

interface LeftSidebarProps {
  onSelectTool: (toolId: string) => void;
  activeTool: string | null;
  documentCount: number;
  ailogicMode: boolean;
  setAilogicMode: (mode: boolean) => void;
  isOpen?: boolean;
  onClose?: () => void;
}

export default function LeftSidebar({
  onSelectTool,
  activeTool,
  documentCount,
  ailogicMode,
  setAilogicMode,
  isOpen = false,
  onClose,
}: LeftSidebarProps) {
  const { t, locale } = useI18n();
  const [expanded, setExpanded] = useState<Record<string, boolean>>({
    extract: true,
    chat: true,
    compare: false,
    analyze: false,
  });

  const [collapsed, setCollapsed] = useState(false);

  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || user?.role === 'ADMIN';

  const sections: ToolSection[] = [
    {
      id: 'extract',
      label: t('sidebar.extract_validate'),
      icon: <FileText className="w-4 h-4" />,
      tools: [
        {
          id: 'extract-ocr',
          name: t('sidebar.ocr_extraction'),
          description: t('sidebar.ocr_extraction_desc'),
          action: () => onSelectTool('extract-ocr'),
          badge: documentCount > 0 ? `${documentCount}` : undefined,
        },
        {
          id: 'validate',
          name: t('sidebar.validate_data'),
          description: t('sidebar.validate_data_desc'),
          action: () => onSelectTool('validate'),
        },
        {
          id: 'history',
          name: t('sidebar.history'),
          description: t('sidebar.history_desc'),
          action: () => onSelectTool('history'),
          icon: <Calendar className="w-4 h-4" />,
        },
        {
          id: 'records-query',
          name: locale === 'vi' ? 'Truy vấn hồ sơ' : 'Records query',
          description: locale === 'vi' ? 'Tìm kiếm, xuất Excel & audit log' : 'Search, Excel export & audit log',
          action: () => onSelectTool('records-query'),
          icon: <Search className="w-4 h-4" />,
        },
      ],
    },
    {
      id: 'chat',
      label: t('sidebar.smart_chat'),
      icon: <Zap className="w-4 h-4" />,
      tools: [
        {
          id: 'vlm-chat',
          name: t('sidebar.vlm_chat'),
          description: t('sidebar.vlm_chat_desc'),
          action: () => onSelectTool('vlm-chat'),
        },
        {
          id: 'rag-chat',
          name: locale === 'vi' ? 'Truy vấn kho RAG' : 'Knowledge RAG',
          description: locale === 'vi' ? 'Hỏi đáp trên toàn bộ kho tài liệu' : 'Ask across the document repository',
          action: () => onSelectTool('rag-chat'),
          icon: <Search className="w-4 h-4" />,
        },
      ],
    },
    {
      id: 'settings',
      label: t('sidebar.configuration'),
      icon: <Settings2 className="w-4 h-4" />,
      tools: [
        {
          id: 'ocr-settings',
          name: t('sidebar.ocr_settings'),
          description: t('sidebar.ocr_settings_desc'),
          action: () => onSelectTool('ocr-settings'),
        },
        {
          id: 'vlm-settings',
          name: t('sidebar.vlm_settings'),
          description: t('sidebar.vlm_settings_desc'),
          action: () => onSelectTool('vlm-settings'),
        },
        {
          id: 'system-workflow',
          name: locale === 'vi' ? 'Cách hệ thống hoạt động' : 'How the system works',
          description: locale === 'vi' ? 'Workflow upload, OCR, mapping, lưu trữ & service' : 'Upload, OCR, mapping, storage and service workflow',
          action: () => onSelectTool('system-workflow'),
          icon: <Workflow className="w-4 h-4" />,
        },
        {
          id: 'field-audit',
          name: locale === 'vi' ? 'Đo lường Field F1' : 'Field F1 audit',
          description: locale === 'vi' ? 'So field, coverage, precision, recall và F1' : 'Compare field coverage, precision, recall and F1',
          action: () => onSelectTool('field-audit'),
          icon: <Target className="w-4 h-4" />,
        },
      ],
    },
  ];

  const simplifiedTools = [
    {
      id: 'digitize',
      name: t('sidebar.digitize_new'),
      icon: <Plus className="w-5 h-5" />,
      description: locale === 'vi' ? 'Số hóa hồ sơ đất đai' : 'Digitize new land documents',
    },
    {
      id: 'vlm-chat',
      name: t('sidebar.ai_assistant'),
      icon: <MessageSquare className="w-5 h-5" />,
      description: locale === 'vi' ? 'Hỏi đáp thông minh với trợ lý AI' : 'Chat with smart AI assistant',
    },
    {
      id: 'search-rag',
      name: t('sidebar.search_db'),
      icon: <Search className="w-5 h-5 " />,
      description: locale === 'vi' ? 'Tìm kiếm hồ sơ địa chính' : 'Search digitalized land database',
    }
  ];

  const toggleSection = (sectionId: string) => {
    setExpanded((prev) => ({
      ...prev,
      [sectionId]: !prev[sectionId],
    }));
  };

  return (
    <>
      {/* Mobile Backdrop */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-background/80 backdrop-blur-sm z-40 md:hidden transition-opacity duration-300"
          onClick={onClose}
        />
      )}

      <div className={cn(
        "bg-sidebar flex flex-col transition-all duration-300 z-50",
        // Mobile positioning
        "fixed inset-y-0 left-0 md:relative",
        isOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
        // Desktop widths
        collapsed ? "md:w-16" : "md:w-64",
        "w-64 border-r border-border shadow-sm"
      )} style={{ boxShadow: 'var(--sidebar-shadow)' }}>
        {/* Header */}
        <div className={cn(
          "flex flex-col border-b border-border transition-all duration-300",
          collapsed ? "p-3 gap-6 items-center" : "p-4 gap-4"
        )}>
          <div className={cn(
            "flex items-center w-full",
            collapsed ? "flex-col gap-4" : "justify-between"
          )}>
            <div className={cn(
              "flex items-center gap-3",
              collapsed && "justify-center"
            )}>
              <div className={cn(
                "w-10 h-10 rounded-xl flex items-center justify-center font-black text-xl select-none transition-pro shadow-lg",
                ailogicMode 
                  ? "bg-primary text-white shadow-primary/20 border border-white/10 font-serif" 
                  : "bg-muted text-foreground border border-border",
                collapsed && "w-11 h-11"
              )}>
                {ailogicMode ? 'A' : 'V'}
              </div>
              {!collapsed && (
                <div className="flex flex-col">
                  <h1 className={cn(
                    "font-bold text-sm leading-tight tracking-tight uppercase",
                    ailogicMode ? "text-primary font-serif" : "text-foreground font-sans"
                  )}>
                    {ailogicMode ? <>Địa Chính <br /> Nhà Đất</> : <>Veritas <br /> System</>}
                  </h1>
                </div>
              )}
            </div>

            <Button
              variant="ghost"
              size="icon"
              onClick={() => setCollapsed(!collapsed)}
              className={cn(
                "h-8 w-8 text-muted-foreground/60 hover:text-primary transition-pro",
                collapsed ? "opacity-50 hover:opacity-100" : "hidden md:flex"
              )}
            >
              <ChevronLeft className={cn("w-4 h-4 transition-transform", collapsed && "rotate-180")} />
            </Button>
          </div>

          {/* Mode Toggle Section */}
          {!collapsed && (
            <div className="px-3 py-2.5 rounded-md bg-background border border-border flex items-center justify-between mt-2"
              style={{ boxShadow: 'var(--shadow-inset)' }}>
              <div className="flex flex-col">
                <Label htmlFor="ailogy-toggle" className="text-[9px] font-black text-muted-foreground uppercase tracking-widest cursor-pointer opacity-70">
                  Hệ thống
                </Label>
                <span className="text-[11px] font-bold text-foreground/80">{ailogicMode ? 'AILOGY' : 'Veritas'}</span>
              </div>
              <Switch
                id="ailogy-toggle"
                checked={ailogicMode}
                onCheckedChange={setAilogicMode}
                className="scale-75"
              />
            </div>
          )}
        </div>

        {/* Tools Area */}
        <div className="flex-1 overflow-y-auto px-2 py-4 space-y-1 custom-scrollbar">
          {ailogicMode ? (
            /* AILOGY MODE */
            <div className="space-y-4">
              <div className="space-y-2">
                {simplifiedTools.map((tool) => {
                  const isActive = activeTool === tool.id;
                  const isDigitize = tool.id === 'digitize';
                  const isSecondary = tool.id === 'vlm-chat' || tool.id === 'search-rag';

                  return (
                    <button
                      key={tool.id}
                      onClick={() => {
                        onSelectTool(tool.id);
                        if (window.innerWidth < 768 && onClose) onClose();
                      }}
                      className={cn(
                        "flex items-center gap-3 rounded-lg transition-all duration-200 group relative",
                        collapsed ? "w-10 h-10 justify-center px-0" : "w-full px-4",
                        isDigitize
                          ? (isActive
                            ? "bg-primary text-primary-foreground mb-4 py-3 scale-[0.97] transition-all duration-100" // Pressed
                            : "bg-muted/40 border border-border/10 shadow-sm hover:shadow-md hover:-translate-y-0.5 mb-4 group hover:bg-muted/60 py-3 transition-all duration-200") // Raised on hover
                          : (isActive
                            ? "py-3 bg-muted border border-border/40 scale-[0.97] transition-all duration-100" // Pressed
                            : "py-3 text-muted-foreground hover:text-foreground hover:bg-muted/50 border border-transparent hover:shadow-sm hover:-translate-y-0.5 transition-all duration-200") // Raised on hover
                      )}
                      style={isActive ? { boxShadow: 'var(--shadow-inset)' } : {}}
                    >
                      {/* Active Indicator Strip (for secondary active items) */}
                      {isActive && isSecondary && (
                        <div className="absolute left-0 top-2 bottom-2 w-1 bg-primary rounded-r-full transition-all z-20" />
                      )}

                      <div className={cn(
                        "transition-transform duration-300 group-hover:scale-110",
                        isActive && isDigitize ? "text-white" : (isActive ? "text-accent-warm" : ""),
                        isDigitize && !isActive && "text-primary"
                      )}>
                        {tool.icon}
                      </div>

                      {!collapsed && (
                        <div className="flex flex-col items-start overflow-hidden relative z-10">
                          <span className={cn(
                            "text-sm tracking-tight whitespace-nowrap transition-colors font-bold",
                            ailogicMode ? "font-serif" : "font-sans",
                            isActive && isDigitize ? "text-primary-foreground" : (isActive ? "text-primary" : ""),
                          )}>
                            {tool.name}
                          </span>
                          <span className={cn(
                            "text-[10px] font-medium transition-colors",
                            isDigitize && isActive ? "text-primary-foreground/70" : (isDigitize ? "text-primary/70 dark:text-muted-foreground/80" : "text-muted-foreground/60")
                          )}>
                            {tool.description}
                          </span>
                        </div>
                      )}

                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            /* VERITAS MODE */
            sections.map((section) => (
              <div key={section.id} className="mb-4">
                {!collapsed && (
                  <button
                    onClick={() => toggleSection(section.id)}
                    className="w-full px-3 py-1.5 flex items-center gap-2 text-muted-foreground hover:text-foreground transition-colors group"
                  >
                    <span className="text-[10px] font-black uppercase tracking-[0.2em] flex-1 text-left opacity-50">{section.label}</span>
                    {expanded[section.id] ? (
                      <ChevronDown className="w-3 h-3" />
                    ) : (
                      <ChevronRight className="w-3 h-3" />
                    )}
                  </button>
                )}

                {(expanded[section.id] || collapsed) && (
                  <div className="space-y-0.5 mt-1">
                    {section.tools.map((tool) => {
                      const isActive = activeTool === tool.id;
                      return (
                        <button
                          key={tool.id}
                          onClick={() => {
                            onSelectTool(tool.id);
                            if (window.innerWidth < 768 && onClose) onClose();
                          }}
                          className={cn(
                            "w-full flex items-center gap-3 transition-pro rounded-md relative",
                            isActive
                              ? "nav-active py-2.5 px-3"
                              : "hover:bg-muted/50 px-3 py-2 text-muted-foreground hover:text-foreground"
                          )}
                          title={collapsed ? tool.name : undefined}
                        >
                          {collapsed ? (
                            <div className={cn(
                              "w-10 h-10 rounded-md flex items-center justify-center transition-pro",
                              isActive ? "bg-primary text-white shadow-sm" : "bg-background border border-border text-muted-foreground"
                            )}>
                              {tool.icon || section.icon}
                            </div>
                          ) : (
                            <div className="flex flex-col items-start min-w-0 w-full">
                              <div className="flex items-center gap-2 w-full justify-between">
                                <span className="text-sm font-semibold tracking-tight truncate">{tool.name}</span>
                                {tool.badge && (
                                  <span className="bg-primary/10 text-primary text-[9px] px-1.5 py-0.5 rounded font-bold">
                                    {tool.badge}
                                  </span>
                                )}
                              </div>
                              <span className="text-[10px] font-medium opacity-60 truncate w-full">{tool.description}</span>
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-border bg-background/30">
          <Button
            variant="ghost"
            className={cn(
              "w-full flex items-center justify-start gap-3 rounded-md hover:bg-destructive/5 hover:text-destructive text-muted-foreground transition-pro h-10",
              collapsed && "justify-center px-2"
            )}
          >
            <LogOut className="w-4 h-4" />
            {!collapsed && <span className="text-sm font-semibold">{t('nav.logout')}</span>}
          </Button>
          {!collapsed && (
            <div className="mt-3 p-2.5 rounded-md border border-border bg-background/50 flex items-center justify-between">
              <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">Veritas v1.0</span>
              <span className="text-[10px] font-bold text-primary">{documentCount} Docs</span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
