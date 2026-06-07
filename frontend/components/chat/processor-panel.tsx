'use client';

import { useState } from 'react';
import { X, Upload, Settings2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

interface ProcessorPanelProps {
  mode: 'extract' | 'compare';
  onClose: () => void;
}

export default function ProcessorPanel({
  mode,
  onClose,
}: ProcessorPanelProps) {
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);

  const handleProcess = async () => {
    setProcessing(true);
    await new Promise(resolve => setTimeout(resolve, 1500));
    setProcessing(false);
  };

  return (
    <div className={cn(
      'fixed inset-0 lg:static lg:h-auto lg:w-96 bg-gradient-to-b from-slate-800 to-slate-900 lg:border-l border-slate-700/50 transform transition-all duration-300 z-40 overflow-y-auto flex flex-col',
      'animate-in slide-in-from-right lg:animate-none'
    )}>
      {/* Header */}
      <div className="sticky top-0 border-b border-slate-700/50 bg-slate-800/80 backdrop-blur-xl p-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold text-white capitalize">
            {mode === 'extract' ? 'Extract Document' : 'Compare Documents'}
          </h3>
          <Button
            onClick={onClose}
            variant="ghost"
            size="sm"
            className="text-slate-400 hover:text-slate-200"
          >
            <X className="w-5 h-5" />
          </Button>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 space-y-4">
        {mode === 'extract' ? (
          <>
            {/* File Upload */}
            <Card className="border-2 border-dashed border-slate-600/50 bg-slate-700/20 hover:bg-slate-700/30 transition-colors p-6 cursor-pointer">
              <div className="flex flex-col items-center justify-center gap-2 text-center">
                <Upload className="w-8 h-8 text-cyan-400" />
                <p className="text-sm font-medium text-white">Drop file here</p>
                <p className="text-xs text-slate-400">or click to browse</p>
              </div>
            </Card>

            {/* OCR Engine Selection */}
            <div className="space-y-2">
              <label className="block text-sm font-medium text-slate-300">
                Select OCR Engine
              </label>
              <div className="space-y-2">
                {['Tesseract', 'Paddle', 'EasyOCR'].map((engine) => (
                  <button
                    key={engine}
                    className="w-full p-3 rounded-lg bg-slate-700/20 hover:bg-slate-700/40 border border-slate-600/30 text-left text-sm text-slate-300 hover:text-cyan-400 transition-all"
                  >
                    {engine}
                  </button>
                ))}
              </div>
            </div>

            {/* Settings */}
            <div className="space-y-2">
              <label className="block text-sm font-medium text-slate-300 flex items-center gap-2">
                <Settings2 className="w-4 h-4" />
                Parameters
              </label>
              <div className="space-y-3 p-3 bg-slate-700/20 rounded-lg">
                <div>
                  <label className="text-xs text-slate-400">Confidence Threshold</label>
                  <input
                    type="range"
                    min="0"
                    max="100"
                    defaultValue="80"
                    className="w-full mt-1"
                  />
                  <p className="text-xs text-slate-400 mt-1">80%</p>
                </div>
              </div>
            </div>
          </>
        ) : (
          <>
            {/* Document Selection */}
            <div className="space-y-2">
              <label className="block text-sm font-medium text-slate-300">
                Document 1
              </label>
              <Card className="border-slate-600/50 bg-slate-700/20 hover:bg-slate-700/30 transition-colors p-3 cursor-pointer">
                <p className="text-sm text-slate-400">Click to select</p>
              </Card>
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-slate-300">
                Document 2
              </label>
              <Card className="border-slate-600/50 bg-slate-700/20 hover:bg-slate-700/30 transition-colors p-3 cursor-pointer">
                <p className="text-sm text-slate-400">Click to select</p>
              </Card>
            </div>

            {/* Comparison Options */}
            <div className="space-y-2">
              <label className="block text-sm font-medium text-slate-300">
                Comparison Type
              </label>
              <div className="space-y-2">
                {['Text Similarity', 'Structure', 'Full Diff'].map((type) => (
                  <button
                    key={type}
                    className="w-full p-3 rounded-lg bg-slate-700/20 hover:bg-slate-700/40 border border-slate-600/30 text-left text-sm text-slate-300 hover:text-purple-400 transition-all"
                  >
                    {type}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Process Button */}
        <Button
          onClick={handleProcess}
          disabled={processing}
          className="w-full bg-gradient-to-r from-cyan-500 to-purple-500 hover:shadow-lg hover:shadow-cyan-500/50 text-white font-medium"
        >
          {processing ? 'Processing...' : 'Start Processing'}
        </Button>

        {/* Results (if any) */}
        {selectedFile && (
          <Card className="bg-green-500/10 border-green-500/30 p-4">
            <p className="text-sm text-green-400">
              ✓ Processing complete! Results added to chat.
            </p>
          </Card>
        )}
      </div>
    </div>
  );
}
