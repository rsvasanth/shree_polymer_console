import React, { useState, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { IconButton } from '@/components/shared/IconButton'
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

        // 1. Get CSRF Token from multiple possible sources
        const getCookie = (name: string) => {
            const value = `; ${document.cookie}`
            const parts = value.split(`; ${name}=`)
            if (parts.length === 2) return parts.pop()?.split(';').shift()
            return null
        }

        const csrfToken = 
            (window as any).csrf_token || // Explicitly set in dash.html
            (window as any).frappe?.csrf_token || 
            getCookie('frappe_csrftoken') || 
            ''

        const formData = new FormData()
        formData.append('file', file)
        formData.append('is_private', '0')
        formData.append('folder', 'Home/Attachments')
        
        // Include CSRF token in body as a fallback for some proxies
        if (csrfToken) {
            formData.append('csrf_token', csrfToken)
        }

        try {
            setUploadProgress(30)
            
            // Manual fetch to ensure headers are exactly what we want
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
                const errorMsg = result.exc_type === 'CSRFTokenError' 
                    ? 'Session Security Error (CSRF). Please refresh and try again.'
                    : (result._server_messages ? 'Server Error' : 'Unknown Error')
                alert('Upload failed: ' + errorMsg)
            }
        } catch (error: any) {
            console.error('Error uploading file:', error)
            alert('Error: ' + (error.message || 'Upload failed'))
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
                <label className="text-mini uppercase tracking-widest text-muted-foreground font-black flex items-center gap-2">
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
                    className="h-7 text-mini font-bold uppercase tracking-tight bg-primary/5 hover:bg-primary/10 text-primary border border-primary/20"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={disabled || isUploading}
                >
                    {isUploading ? <Loader2 className="h-3 w-3 animate-spin mr-1" /> : <UploadCloud className="h-3 w-3 mr-1" />}
                    Add Document
                </Button>
            </div>

            {isUploading && (
                <div className="space-y-1.5 animate-in fade-in zoom-in duration-200">
                    <div className="flex items-center justify-between text-tiny font-bold text-primary italic">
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
                        <span className="text-tiny uppercase tracking-tighter font-bold">No documents attached</span>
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
                        <span className="text-mini font-bold truncate max-w-[120px] text-slate-700">
                            {getFileName(url)}
                        </span>
                        <IconButton
                            aria-label="Remove attachment"
                            variant="ghost"
                            className="h-5 w-5 rounded-full hover:bg-red-50 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                            onClick={() => onRemove(url)}
                            disabled={disabled}
                        >
                            <X className="h-3 w-3" />
                        </IconButton>
                    </Badge>
                ))}
            </div>
        </div>
    )
}
