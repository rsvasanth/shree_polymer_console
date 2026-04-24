import React, { useState, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Paperclip, X, FileText, ImageIcon, Loader2, UploadCloud } from 'lucide-react'

export interface AttachmentData {
    file_name: string
    content: string
}

interface AttachmentSectionProps {
    attachments: AttachmentData[]
    onAdd: (attachment: AttachmentData) => void
    onRemove: (fileName: string) => void
    title?: string
    disabled?: boolean
}

export function AttachmentSection({
    attachments,
    onAdd,
    onRemove,
    title = "Attachments",
    disabled = false
}: AttachmentSectionProps) {
    const [isUploading, setIsUploading] = useState(false)
    const [uploadProgress, setUploadProgress] = useState(0)
    const fileInputRef = useRef<HTMLInputElement>(null)

    const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0]
        if (!file) return

        setIsUploading(true)
        setUploadProgress(10)

        const reader = new FileReader()
        
        reader.onprogress = (event) => {
            if (event.lengthComputable) {
                const progress = Math.round((event.loaded / event.total) * 100)
                setUploadProgress(progress)
            }
        }

        reader.onload = async () => {
            try {
                const base64String = (reader.result as string).split(',')[1]
                onAdd({
                    file_name: file.name,
                    content: base64String
                })
                setUploadProgress(100)
            } catch (error) {
                console.error('Error reading file:', error)
                alert('Error reading file')
            } finally {
                setTimeout(() => {
                    setIsUploading(false)
                    setUploadProgress(0)
                    if (fileInputRef.current) fileInputRef.current.value = ''
                }, 500)
            }
        }

        reader.onerror = () => {
            alert('Failed to read file')
            setIsUploading(false)
        }

        reader.readAsDataURL(file)
    }

    const getFileIcon = (fileName: string) => {
        const ext = fileName.split('.').pop()?.toLowerCase()
        if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext || '')) return <ImageIcon className="h-4 w-4" />
        return <FileText className="h-4 w-4" />
    }

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between">
                <label className="text-[10px] uppercase tracking-widest text-muted-foreground font-black flex items-center gap-2">
                    <Paperclip className="h-3 w-3" />
                    {title}
                </label>
                <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileSelect}
                    className="hidden"
                    disabled={disabled || isUploading}
                />
                <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-[10px] font-bold uppercase tracking-tight bg-primary/5 hover:bg-primary/10 text-primary border border-primary/20"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={disabled || isUploading}
                >
                    {isUploading ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <UploadCloud className="h-3 w-3 mr-1" />}
                    Add Document
                </Button>
            </div>

            {isUploading && (
                <div className="space-y-1.5 animate-in fade-in zoom-in duration-200">
                    <div className="flex items-center justify-between text-[9px] font-bold text-primary italic">
                        <span>Streaming to Ops ERP...</span>
                        <span>{uploadProgress}%</span>
                    </div>
                    <Progress value={uploadProgress} className="h-1" />
                </div>
            )}

            <div className="flex flex-wrap gap-2">
                {attachments.length === 0 && !isUploading && (
                    <div className="w-full py-4 border-2 border-dashed border-muted/50 rounded-xl flex flex-col items-center justify-center gap-1 opacity-50">
                        <Paperclip className="h-5 w-5 text-muted-foreground" />
                        <span className="text-[9px] uppercase tracking-tighter font-bold">No documents attached</span>
                    </div>
                )}
                {attachments.map((att, idx) => (
                    <Badge
                        key={idx}
                        variant="secondary"
                        className="pl-2 pr-1 py-1 h-8 rounded-lg flex items-center gap-2 bg-white border shadow-sm group animate-in slide-in-from-bottom-1 duration-200"
                    >
                        <div className="p-1 bg-primary/5 rounded">
                            {getFileIcon(att.file_name)}
                        </div>
                        <span className="text-[10px] font-bold truncate max-w-[120px] text-slate-700">
                            {att.file_name}
                        </span>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-5 w-5 rounded-full hover:bg-red-50 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={() => onRemove(att.file_name)}
                            disabled={disabled}
                        >
                            <X className="h-3 w-3" />
                        </Button>
                    </Badge>
                ))}
            </div>
        </div>
    )
}
