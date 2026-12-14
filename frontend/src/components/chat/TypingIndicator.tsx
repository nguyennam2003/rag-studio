/**
 * Typing indicator component for showing when AI is responding
 */
import { motion } from 'framer-motion'
import { Bot } from 'lucide-react'
import { cn } from '@/lib/utils'

interface TypingIndicatorProps {
  className?: string
}

export function TypingIndicator({ className }: TypingIndicatorProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.2 }}
      className={cn('flex gap-3 max-w-4xl mr-auto', className)}
    >
      <div className="shrink-0 w-8 h-8 rounded-full bg-primary/12 text-primary border border-primary/20 flex items-center justify-center">
        <Bot className="w-4 h-4" aria-hidden="true" />
      </div>

      <div className="flex-1">
        <div className="inline-flex items-center gap-2.5 bg-card border px-3.5 py-2.5 rounded-2xl rounded-tl-sm shadow-xs">
          <div className="flex gap-1" aria-hidden="true">
            {[0, 0.2, 0.4].map((delay, idx) => (
              <motion.span
                key={idx}
                className="w-1.5 h-1.5 bg-primary/70 rounded-full"
                animate={{ scale: [1, 1.3, 1], opacity: [0.5, 1, 0.5] }}
                transition={{ duration: 1.2, repeat: Infinity, delay }}
              />
            ))}
          </div>
          <span className="text-xs text-muted-foreground">Đang truy xuất &amp; tổng hợp câu trả lời...</span>
        </div>
      </div>
    </motion.div>
  )
}
