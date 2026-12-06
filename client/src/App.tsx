import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom'
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { AuthGate } from '@/components/AuthGate'
import { OfflineSync, OutboxReady, SyncIndicator } from '@/components/OfflineSync'
import { UnauthorizedError } from '@/lib/api'
import { CACHE_MAX_AGE, persistOptions } from '@/lib/persist'
import { BarChart3, CalendarDays, History } from 'lucide-react'
import { SettingsMenu } from '@/components/SettingsMenu'
import { Toaster } from '@/components/ui/sonner'
import { UpdatePrompt } from '@/components/UpdatePrompt'
import { cn } from '@/lib/utils'
import Today from '@/pages/Today'
import HistoryPage from '@/pages/History'
import Reports from '@/pages/Reports'
import BalanceRadar from '@/pages/BalanceRadar'
import AskAI from '@/pages/AskAI'
import EventNames from '@/pages/EventNames'
import EventSummary from '@/pages/EventSummary'

// If any request says we're signed out (e.g. the token expired), re-check the session
// so the login screen appears.
function recheckSession(error: unknown) {
  if (error instanceof UnauthorizedError) {
    queryClient.invalidateQueries({ queryKey: ['session'] })
  }
}

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      // The session check itself failing with 401 just means "show the login form".
      // Re-checking it here would retry forever.
      if (query.queryKey[0] === 'session') return
      recheckSession(error)
    },
  }),
  mutationCache: new MutationCache({ onError: recheckSession }),
  defaultOptions: {
    queries: {
      retry: (failureCount, error) => !(error instanceof UnauthorizedError) && failureCount < 1,
      refetchOnWindowFocus: false,
      // Must be at least as long as the saved cache's maxAge, or saved data gets dropped early.
      gcTime: CACHE_MAX_AGE,
    },
  },
})

const tabs = [
  { to: '/', label: 'Today', icon: CalendarDays },
  { to: '/history', label: 'History', icon: History },
  { to: '/reports', label: 'Reports', icon: BarChart3 },
]

function Nav({ className, mobile }: { className?: string; mobile?: boolean }) {
  return (
    <nav className={className}>
      {tabs.map(({ to, label, icon: Icon }) => (
        <NavLink
          key={to}
          to={to}
          end={to === '/'}
          className={({ isActive }) =>
            cn(
              'flex items-center gap-1.5 rounded-lg text-sm transition',
              mobile ? 'flex-1 flex-col py-2 text-xs' : 'px-3 py-1.5',
              isActive ? 'font-medium text-foreground' : 'text-muted-foreground hover:text-foreground',
              isActive && !mobile && 'bg-muted',
            )
          }
        >
          <Icon className="size-4" />
          {label}
        </NavLink>
      ))}
    </nav>
  )
}

export default function App() {
  return (
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <AuthGate>
      <OutboxReady>
      <OfflineSync />
      <BrowserRouter>
        <div className="min-h-screen bg-background text-foreground">
          <header className="border-b">
            <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
              <span className="font-semibold">Timefulness</span>
              <div className="flex items-center gap-1">
                <SyncIndicator />
                <Nav className="hidden gap-1 sm:flex" />
                <SettingsMenu />
              </div>
            </div>
          </header>

          <main className="mx-auto max-w-3xl px-4 py-6 pb-24 sm:pb-6">
            <Routes>
              <Route path="/" element={<Today />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/reports/balance" element={<BalanceRadar />} />
              <Route path="/reports/ask" element={<AskAI />} />
              <Route path="/reports/events" element={<EventNames />} />
              <Route path="/reports/events/:name" element={<EventSummary />} />
            </Routes>
          </main>

          <Nav mobile className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-background sm:hidden" />
        </div>
        <Toaster />
        <UpdatePrompt />
      </BrowserRouter>
      </OutboxReady>
      </AuthGate>
    </PersistQueryClientProvider>
  )
}
