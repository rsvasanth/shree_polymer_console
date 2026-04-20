import React, { useState, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Paperclip, X, FileText, ImageIcon, Loader2, UploadCloud } from 'lucide-react'

interface AttachmentSectionProps {
    urls: string[]
    onAdd: (url: string) => void
    onRemove: (url: string) => void
    title?: string
    disabled?: boolean
}

export function AttachmentSection({
    urls,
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

        const formData = new FormData()
        formData.append('file', file)
        formData.append('is_private', '0') // Make public as requested for easier preview
        formData.append('folder', 'Home/Attachments')

        const getCookie = (name: string) => {
            const value = `; ${document.cookie}`
            const parts = value.split(`; ${name}=`)
            if (parts.length === 2) return parts.pop()?.split(';').shift()
            return null
        }

        try {
            // We use the relative path if on the same site, 
            // but for Ops transactions we likely need to upload to the Ops site.
            // However, the Console usually works by proxying through its own backend 
            // OR direct upload if CORS is configured.
            // Using /api/method/upload_file assumes we are on the target site.
            
            const csrfToken = (window as any).frappe?.csrf_token || getCookie('frappe_csrftoken') || ''
            
            setUploadProgress(30)
            const response = await fetch('/api/method/upload_file', {
                method: 'POST',
                headers: {
                    'X-Frappe-CSRF-Token': csrfToken,
                },
                body: formData
            })

            setUploadProgress(70)
            const result = await response.json()
            
            if (result.message && result.message.file_url) {
                onAdd(result.message.file_url)
                setUploadProgress(100)
            } else {
                console.error('Upload failed:', result)
                alert('Upload failed: ' + (result.exc || 'Unknown error'))
            }
        } catch (error) {
            console.error('Error uploading file:', error)
            alert('Error uploading file. Check console.')
        } finally {
            setTimeout(() => {
                setIsUploading(false)
                setUploadProgress(0)
                if (fileInputRef.current) fileInputRef.current.value = ''
            }, 500)
        }
    }

    const getFileIcon = (url: string) => {
        const ext = url.split('.').pop()?.toLowerCase()
        if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext || '')) return <ImageIcon className="h-4 w-4" />
        return <FileText className="h-4 w-4" />
    }

    const getFileName = (url: string) => {
        return url.split('/').pop() || 'File'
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
                        <span>Uploading to Ops ERP...</span>
                        <span>{uploadProgress}%</span>
                    </div>
                    <Progress value={uploadProgress} className="h-1" />
                </div>
            )}

            <div className="flex flex-wrap gap-2">
                {urls.length === 0 && !isUploading && (
                    <div className="w-full py-4 border-2 border-dashed border-muted/50 rounded-xl flex flex-col items-center justify-center gap-1 opacity-50">
                        <Paperclip className="h-5 w-5 text-muted-foreground" />
                        <span className="text-[9px] uppercase tracking-tighter font-bold">No documents attached</span>
                    </div>
                )}
                {urls.map((url, idx) => (
                    <Badge
                        key={idx}
                        variant="secondary"
                        className="pl-2 pr-1 py-1 h-8 rounded-lg flex items-center gap-2 bg-white border shadow-sm group animate-in slide-in-from-bottom-1 duration-200"
                    >
                        <div className="p-1 bg-primary/5 rounded">
                            {getFileIcon(url)}
                        </div>
                        <span className="text-[10px] font-bold truncate max-w-[120px] text-slate-700">
                            {getFileName(url)}
                        </span>
                        <Button
                            variant="ghost"
                            size="icon"
                            className="h-5 w-5 rounded-full hover:bg-red-50 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={() => onRemove(url)}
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
