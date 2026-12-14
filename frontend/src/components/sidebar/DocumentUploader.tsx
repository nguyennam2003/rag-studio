/**
 * Document uploader component with drag and drop and validation feedback
 */
import { useCallback, useState } from 'react'
import { useDropzone, FileRejection } from 'react-dropzone'
import { Upload, FileText, X, AlertCircle, CheckCircle2 } from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useDocumentStore } from '@/stores/documentStore'
import { toast } from '@/stores/toastStore'
import { apiService } from '@/services/api'
import { cn, formatFileSize } from '@/lib/utils'

interface FileWithProgress {
  id: string
  file: File
  progress: number
  status: 'pending' | 'uploading' | 'completed' | 'error'
  error?: string
}

const MAX_FILE_SIZE = 20 * 1024 * 1024 // 20 MB (matches backend config)

interface DocumentUploaderProps {
  compact?: boolean
  onUploadComplete?: () => void
}

export function DocumentUploader({ compact = false, onUploadComplete }: DocumentUploaderProps) {
  const [uploadingFiles, setUploadingFiles] = useState<FileWithProgress[]>([])
  const { addDocument } = useDocumentStore()

  const onDrop = useCallback(async (acceptedFiles: File[]) => {
    if (acceptedFiles.length === 0) return

    const newFiles: FileWithProgress[] = acceptedFiles.map((file, idx) => ({
      id: `${file.name}-${file.size}-${Date.now()}-${idx}`,
      file,
      progress: 0,
      status: 'pending'
    }))

    setUploadingFiles(prev => [...prev, ...newFiles])

    for (const item of newFiles) {
      try {
        setUploadingFiles(prev =>
          prev.map(f => (f.id === item.id ? { ...f, status: 'uploading' } : f))
        )

        const response = await apiService.uploadDocumentWithProgress(item.file, (progress) => {
          setUploadingFiles(prev =>
            prev.map(f => (f.id === item.id ? { ...f, progress } : f))
          )
        })

        setUploadingFiles(prev =>
          prev.map(f => (f.id === item.id ? { ...f, status: 'completed', progress: 100 } : f))
        )

        addDocument(response.document)
        toast.success('Đã tải lên tài liệu', `${item.file.name} đang được lập chỉ mục.`)
        onUploadComplete?.()

        setTimeout(() => {
          setUploadingFiles(prev => prev.filter(f => f.id !== item.id))
        }, 2500)
      } catch (error) {
        const errorMessage = apiService.handleApiError(error)
        setUploadingFiles(prev =>
          prev.map(f => (f.id === item.id ? { ...f, status: 'error', error: errorMessage } : f))
        )
        toast.error(`Tải lên thất bại: ${item.file.name}`, errorMessage)
      }
    }
  }, [addDocument, onUploadComplete])

  const onDropRejected = useCallback((rejections: FileRejection[]) => {
    rejections.forEach(({ file, errors }) => {
      const reasons = errors.map((e) => {
        if (e.code === 'file-too-large') return 'Dung lượng vượt quá 20 MB'
        if (e.code === 'file-invalid-type') return 'Chỉ hỗ trợ PDF, DOCX, TXT'
        return e.message
      })
      toast.error(`Không thể tải "${file.name}"`, reasons.join('. '))
    })
  }, [])

  const { getRootProps, getInputProps, isDragActive } = useDropzone({
    onDrop,
    onDropRejected,
    accept: {
      'application/pdf': ['.pdf'],
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': ['.docx'],
      'text/plain': ['.txt']
    },
    maxSize: MAX_FILE_SIZE,
    multiple: true
  })

  const removeUploadingFile = (id: string) => {
    setUploadingFiles(prev => prev.filter(f => f.id !== id))
  }

  return (
    <div className="space-y-3">
      <div
        {...getRootProps()}
        className={cn(
          'border-2 border-dashed rounded-xl text-center cursor-pointer transition-colors',
          'hover:border-primary/60 hover:bg-primary/5',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          isDragActive ? 'border-primary bg-primary/10' : 'border-border bg-card/40',
          compact ? 'p-4' : 'p-6'
        )}
      >
        <input {...getInputProps()} aria-label="Chọn tài liệu để tải lên" />
        <div className="flex flex-col items-center gap-2">
          <div
            className={cn(
              'rounded-full flex items-center justify-center transition-colors',
              compact ? 'w-9 h-9' : 'w-11 h-11',
              isDragActive ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'
            )}
          >
            <Upload className={compact ? 'w-4 h-4' : 'w-5 h-5'} aria-hidden="true" />
          </div>
          <div className="text-sm">
            {isDragActive ? (
              <p className="text-primary font-medium">Thả tệp vào đây để tải lên...</p>
            ) : (
              <>
                <p className="font-medium text-foreground">
                  Kéo thả tài liệu vào đây hoặc <span className="text-primary underline underline-offset-2">chọn tệp</span>
                </p>
                <p className="text-muted-foreground text-xs mt-1">
                  Hỗ trợ PDF, DOCX, TXT (UTF-8) • Tối đa 20 MB mỗi tệp
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      <AnimatePresence>
        {uploadingFiles.map((item) => (
          <motion.div
            key={item.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="border rounded-xl p-3 bg-card"
          >
            <div className="flex items-start gap-3">
              <div className="shrink-0 mt-0.5">
                {item.status === 'error' ? (
                  <AlertCircle className="w-4 h-4 text-destructive" aria-hidden="true" />
                ) : item.status === 'completed' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" aria-hidden="true" />
                ) : (
                  <FileText className="w-4 h-4 text-primary" aria-hidden="true" />
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <p className="text-sm font-medium truncate">{item.file.name}</p>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 shrink-0"
                    onClick={() => removeUploadingFile(item.id)}
                    aria-label="Ẩn mục tải lên"
                  >
                    <X className="w-3.5 h-3.5" aria-hidden="true" />
                  </Button>
                </div>

                <div className="flex items-center gap-2 text-xs text-muted-foreground mb-1.5">
                  <span>{formatFileSize(item.file.size)}</span>
                  <span>•</span>
                  <span
                    className={cn(
                      item.status === 'completed' && 'text-emerald-600 dark:text-emerald-400 font-medium',
                      item.status === 'error' && 'text-destructive font-medium'
                    )}
                  >
                    {item.status === 'pending' && 'Đang chờ...'}
                    {item.status === 'uploading' && `Đang tải lên (${item.progress}%)...`}
                    {item.status === 'completed' && 'Đã tải lên — đang lập chỉ mục'}
                    {item.status === 'error' && 'Tải lên thất bại'}
                  </span>
                </div>

                {item.status === 'uploading' && (
                  <Progress value={item.progress} className="h-1.5" />
                )}

                {item.status === 'error' && item.error && (
                  <p className="text-xs text-destructive mt-1">{item.error}</p>
                )}
              </div>
            </div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  )
}
