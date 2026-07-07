import React, { useState, useRef } from 'react'
import { Button, Tag, InlineLoading } from '@carbon/react'
import { IconButton } from '@/components/shared/IconButton'
import { Attachment, Document, CloudUpload } from '@carbon/icons-react'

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

        const getCookie = (name: string) => {
            const value = `; ${document.cookie}`
            const parts = value.split(`; ${name}=`)
            if (parts.length === 2) return parts.pop()?.split(';').shift()
            return null
        }

        const csrfToken =
            (window as any).csrf_token ||
            (window as any).frappe?.csrf_token ||
            getCookie('frappe_csrftoken') ||
            ''

        const formData = new FormData()
        formData.append('file', file)
        formData.append('is_private', '0')
        formData.append('folder', 'Home/Attachments')

        if (csrfToken) {
            formData.append('csrf_token', csrfToken)
        }

        try {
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
                const errorMsg = result.exc_type === 'CSRFTokenError'
                    ? 'Session Security Error (CSRF). Please refresh and try again.'
                    : (result._server_messages ? 'Server Error' : 'Unknown Error')
                alert('Upload failed: ' + errorMsg)
            }
        } catch (error: any) {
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
        if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext || '')) return <Document size={16} />
        return <Document size={16} />
    }

    const getFileName = (url: string) => {
        return url.split('/').pop() || 'File'
    }

    return (
        <div className="space-y-3">
            <div className="flex items-center justify-between">
                <label className="text-mini uppercase tracking-widest text-muted-foreground font-semibold flex items-center gap-2">
                    <Attachment size={12} />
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
                    kind="ghost"
                    size="sm"
                    className="h-7 text-mini font-bold uppercase tracking-tight bg-primary/5 hover:bg-primary/10 text-primary border border-primary/20"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={disabled || isUploading}
                    renderIcon={isUploading ? undefined : CloudUpload}
                >
                    {isUploading ? <InlineLoading description="Uploading..." /> : 'Add Document'}
                </Button>
            </div>

            {isUploading && (
                <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-tiny font-bold text-primary">
                        <span>Uploading to Ops ERP...</span>
                        <span>{uploadProgress}%</span>
                    </div>
                    <div className="w-full bg-muted rounded-full h-1 overflow-hidden">
                        <div className="h-full bg-primary rounded-full transition-all" style={{ width: `${uploadProgress}%` }} />
                    </div>
                </div>
            )}

            <div className="flex flex-wrap gap-2">
                {urls.length === 0 && !isUploading && (
                    <div className="w-full py-4 border-2 border-dashed border-muted/50 rounded-sm flex flex-col items-center justify-center gap-1 opacity-50">
                        <Attachment size={20} className="text-muted-foreground" />
                        <span className="text-tiny uppercase tracking-tighter font-bold">No documents attached</span>
                    </div>
                )}
                {urls.map((url, idx) => (
                    <Tag
                        key={idx}
                        type="gray"
                        filter
                        onClose={() => !disabled && onRemove(url)}
                        className="pl-2 pr-1 py-1 h-8 rounded-lg flex items-center gap-2 bg-white border shadow-sm"
                    >
                        <div className="p-1 bg-primary/5 rounded">
                            {getFileIcon(url)}
                        </div>
                        <span className="text-mini font-bold truncate max-w-[120px] text-slate-700">
                            {getFileName(url)}
                        </span>
                    </Tag>
                ))}
            </div>
        </div>
    )
}
