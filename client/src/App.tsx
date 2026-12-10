import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom'
import { QueryClient } from '@tanstack/react-query'
import { ThemeProvider } from 'next-themes'
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client'
import { AuthGate } from '@/components/AuthGate'
import { DeviceGate } from '@/components/DeviceGate'
import { OfflineSync, OutboxReady, SyncIndicator } from '@/components/OfflineSync'
import { UnauthorizedError } from '@/lib/api'
import { CACHE_MAX_AGE, persistOptions } from '@/lib/persist'
import { BarChart3, CalendarDays, History } from 'lucide-react'
import { SettingsMenu } from '@/components/SettingsMenu'
import { Toaster } from '@/components/ui/sonner'
import { InstallBanner } from '@/components/InstallBanner'
import { WelcomeTour } from '@/components/WelcomeTour'
import { UpdatePrompt } from '@/components/UpdatePrompt'
import { cn } from '@/lib/utils'
import { Logo } from '@/components/Logo'
import Today from '@/pages/Today'
import HistoryPage from '@/pages/History'
import Reports from '@/pages/Reports'
import BalanceRadar from '@/pages/BalanceRadar'
import AskAI from '@/pages/AskAI'
import MoodCalendar from '@/pages/MoodCalendar'
import EventNames from '@/pages/EventNames'
import EventSummary from '@/pages/EventSummary'
import Goals from '@/pages/Goals'
import GoalDetail from '@/pages/GoalDetail'
import WeeklyReport from '@/pages/WeeklyReport'
import Friends from '@/pages/Friends'

const queryClient: QueryClient = new QueryClient({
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
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem storageKey="timefulness-theme" disableTransitionOnChange>
    <PersistQueryClientProvider client={queryClient} persistOptions={persistOptions}>
      <AuthGate>
      <DeviceGate>
      <OutboxReady>
      <OfflineSync />
      <WelcomeTour />
      <BrowserRouter>
        <div className="min-h-screen bg-background text-foreground">
          <header className="border-b">
            <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
              <span className="flex items-center gap-2 font-semibold">
                <Logo className="size-7" />
                Timefulness
              </span>
              <div className="flex items-center gap-1">
                <SyncIndicator />
                <Nav className="hidden gap-1 sm:flex" />
                <SettingsMenu />
              </div>
            </div>
          </header>
          <InstallBanner />

          <main className="mx-auto max-w-3xl px-4 py-6 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-6">
            <Routes>
              <Route path="/" element={<Today />} />
              <Route path="/history" element={<HistoryPage />} />
              <Route path="/reports" element={<Reports />} />
              <Route path="/reports/weekly" element={<WeeklyReport />} />
              <Route path="/reports/balance" element={<BalanceRadar />} />
              <Route path="/reports/goals" element={<Goals />} />
              <Route path="/reports/goals/:id" element={<GoalDetail />} />
              <Route path="/reports/mood" element={<MoodCalendar />} />
              <Route path="/reports/friends" element={<Friends />} />
              <Route path="/reports/ask" element={<AskAI />} />
              <Route path="/reports/events" element={<EventNames />} />
              <Route path="/reports/events/:name" element={<EventSummary />} />
            </Routes>
          </main>

          <Nav mobile className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-background pb-[max(env(safe-area-inset-bottom),0.5rem)] sm:hidden" />
        </div>
      </BrowserRouter>
      </OutboxReady>
      </DeviceGate>
      </AuthGate>
      {/* Outside the login gate, so "new version available" also shows on the login screen. */}
      <Toaster />
      <UpdatePrompt />
    </PersistQueryClientProvider>
    </ThemeProvider>
  )
}
