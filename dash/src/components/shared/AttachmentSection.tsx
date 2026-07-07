import React, { useState, useRef } from 'react'
import { Button, Tag, InlineLoading, ProgressBar, Stack } from '@carbon/react'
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

    const getFileName = (url: string) => {
        return url.split('/').pop() || 'File'
    }

    return (
        <Stack gap={4}>
            <div className="spp-row spp-row--between">
                <p className="spp-kv__label">
                    <Attachment size={12} aria-hidden="true" />
                    {' '}{title}
                </p>
                {/* Hidden file input — cds--visually-hidden clips to 1×1 px */}
                <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileSelect}
                    className="cds--visually-hidden"
                    tabIndex={-1}
                    disabled={disabled || isUploading}
                    aria-hidden="true"
                />
                <Button
                    kind="ghost"
                    size="sm"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={disabled || isUploading}
                    renderIcon={isUploading ? undefined : CloudUpload}
                >
                    {isUploading ? <InlineLoading description="Uploading..." /> : 'Add Document'}
                </Button>
            </div>

            {isUploading && (
                <ProgressBar
                    label="Uploading to Ops ERP..."
                    value={uploadProgress}
                    max={100}
                    size="sm"
                />
            )}

            <div className="spp-row">
                {urls.length === 0 && !isUploading && (
                    <div className="spp-empty-state">
                        <Attachment size={20} aria-hidden="true" />
                        <p className="spp-text-secondary">No documents attached</p>
                    </div>
                )}
                {urls.map((url, idx) => (
                    <Tag
                        key={idx}
                        type="gray"
                        filter
                        onClose={() => !disabled && onRemove(url)}
                    >
                        <Document size={16} aria-hidden="true" />
                        {' '}{getFileName(url)}
                    </Tag>
                ))}
            </div>
        </Stack>
    )
}
