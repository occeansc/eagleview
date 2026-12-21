'use client'

import { EagleIcon } from '@/components/Icons'

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <main className="min-h-dvh flex items-center justify-center px-6 pt-[env(safe-area-inset-top,0px)]">
      <div className="text-center">
        <EagleIcon size={48} className="mx-auto mb-4 text-slate-200 dark:text-slate-700" />
        <p className="font-semibold text-slate-600 dark:text-slate-400 text-lg">Market data unavailable</p>
        <button
          onClick={reset}
          className="mt-4 px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold hover:bg-slate-700 dark:hover:bg-slate-300 transition-colors"
        >
          Retry
        </button>
      </div>
    </main>
  )
}
