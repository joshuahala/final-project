import logoDark from '@/assets/time_logo_black_512.png'
import logoLight from '@/assets/time_logo_white_512.png'
import { cn } from '@/lib/utils'

/** The app logo: the black one normally, the white one in dark mode. */
export function Logo({ className }: { className?: string }) {
  return (
    <>
      <img src={logoDark} alt="" className={cn('dark:hidden', className)} />
      <img src={logoLight} alt="" className={cn('hidden dark:block', className)} />
    </>
  )
}
