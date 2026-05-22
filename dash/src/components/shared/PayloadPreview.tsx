import React from 'react';
import { X, Copy, Check, Terminal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { IconButton } from '@/components/shared/IconButton';
import { useState } from 'react';

interface PayloadPreviewProps {
    payload: any;
    onClose: () => void;
}

export const PayloadPreview = ({ payload, onClose }: PayloadPreviewProps) => {
    const [copied, setCopied] = useState(false);

    const handleCopy = () => {
        navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    return (
        <div className="absolute inset-0 z-[100] bg-background/95 backdrop-blur-xl flex flex-col animate-in fade-in duration-300">
            <header className="p-4 border-b bg-muted/50 flex items-center justify-between">
                <div className="flex items-center gap-3">
                    <div className="p-2 bg-primary/10 rounded-lg">
                        <Terminal className="h-5 w-5 text-primary" />
                    </div>
                    <div>
                        <h3 className="text-lg font-bold uppercase tracking-tight">Full Payload Preview</h3>
                        <p className="text-mini text-muted-foreground font-semibold uppercase tracking-widest leading-none">Developer Transaction Inspection</p>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <Button 
                        variant="outline" 
                        size="sm" 
                        onClick={handleCopy}
                        className="font-bold gap-2 bg-background border-2"
                    >
                        {copied ? (
                            <>
                                <Check className="h-4 w-4 text-green-600" />
                                <span className="text-green-600">COPIED</span>
                            </>
                        ) : (
                            <>
                                <Copy className="h-4 w-4" />
                                <span>COPY JSON</span>
                            </>
                        )}
                    </Button>
                    <IconButton
                        aria-label="Close payload preview"
                        variant="ghost"
                        onClick={onClose}
                        className="hover:bg-red-500/10 hover:text-red-500"
                    >
                        <X className="h-6 w-6" />
                    </IconButton>
                </div>
            </header>
            <main className="flex-1 overflow-auto p-6 bg-slate-950">
                <pre className="font-mono text-xs leading-relaxed text-blue-300 selection:bg-blue-500/30">
                    {JSON.stringify(payload, null, 2)}
                </pre>
            </main>
            <footer className="p-4 border-t bg-muted/30 text-mini font-bold text-muted-foreground uppercase tracking-widest text-center">
                This payload represents the exact data structure being dispatched to both Ops and Legacy systems.
            </footer>
        </div>
    );
};
