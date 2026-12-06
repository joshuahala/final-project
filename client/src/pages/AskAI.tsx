import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ChevronLeft, Loader2, Sparkles } from 'lucide-react'
import { api } from '@/lib/api'
import { useOnline } from '@/lib/useOnline'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'

const EXAMPLES = [
  'How much time did I spend on video games last month?',
  'Which two activities do I tend to do on the same days?',
  'What time do I usually go to bed?',
  'Which category did I spend the most time on this week?',
]

export default function AskAI() {
  const [question, setQuestion] = useState('')
  const [asked, setAsked] = useState('')
  const online = useOnline()

  const ask = useMutation({
    mutationFn: (q: string) =>
      api.askQuestion({
        question: q,
        today: format(new Date(), 'yyyy-MM-dd'),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
  })

  function submit(q: string) {
    const text = q.trim()
    if (!text || ask.isPending || !online) return
    setQuestion(text)
    setAsked(text)
    ask.mutate(text)
  }

  return (
    <div className="space-y-4">
      <div>
        <Link to="/reports" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground">
          <ChevronLeft className="size-4" /> Reports
        </Link>
        <h1 className="text-xl font-semibold">Ask AI</h1>
        <p className="text-sm text-muted-foreground">Ask a question about your time. The AI looks up the answer in your data.</p>
      </div>

      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault()
          submit(question)
        }}
      >
        <Textarea
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit(question)
            }
          }}
          placeholder="How much time did I spend studying last week?"
          rows={2}
          maxLength={1000}
        />
        <Button type="submit" disabled={!question.trim() || ask.isPending || !online}>
          {ask.isPending ? <Loader2 className="size-4 animate-spin" /> : <Sparkles className="size-4" />}
          Ask
        </Button>
        {!online && (
          <p className="text-sm text-muted-foreground">Asking the AI needs an internet connection.</p>
        )}
      </form>

      {!asked && (
        <div className="flex flex-wrap gap-2">
          {EXAMPLES.map((q) => (
            <button
              key={q}
              type="button"
              disabled={!online}
              onClick={() => submit(q)}
              className="rounded-full border px-3 py-1 text-left text-sm text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              {q}
            </button>
          ))}
        </div>
      )}

      {ask.isPending && <p className="text-sm text-muted-foreground">Looking through your data…</p>}
      {ask.error && <p className="text-sm text-destructive">{ask.error.message}</p>}

      {ask.data && (
        <div className="space-y-3 rounded-lg border p-4">
          <p className="text-xs text-muted-foreground">{asked}</p>
          <p className="whitespace-pre-wrap">{ask.data.answer}</p>
          {ask.data.queries.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted-foreground">
                {ask.data.queries.length} {ask.data.queries.length === 1 ? 'query' : 'queries'} used
              </summary>
              <div className="mt-2 space-y-2">
                {ask.data.queries.map((q, i) => (
                  <div key={i} className="rounded-md bg-muted p-2">
                    <pre className="overflow-x-auto whitespace-pre-wrap text-xs">{q.sql}</pre>
                    <div className={q.error ? 'mt-1 text-xs text-destructive' : 'mt-1 text-xs text-muted-foreground'}>
                      {q.error ? q.error : `${q.rows ?? 0} row${q.rows === 1 ? '' : 's'}`}
                    </div>
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  )
}
