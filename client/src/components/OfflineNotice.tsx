/** Shown where data can't be displayed because the device is offline and nothing was saved. */
export function OfflineNotice({ what = 'This' }: { what?: string }) {
  return (
    <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
      {what} isn't saved on this device yet. Connect to the internet and open it once to make it
      available offline.
    </p>
  )
}
