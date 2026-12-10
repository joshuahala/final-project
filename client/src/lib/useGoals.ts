import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api'

export function useGoals() {
  return useQuery({ queryKey: ['goals'], queryFn: api.getGoals })
}

/** The current time, refreshed every minute, so progress moves on and rolls over at midnight. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}
