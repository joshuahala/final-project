import { useEffect, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  INSTALL_TEXT,
  INSTALL_TITLE,
  InstallSteps,
} from "@/components/InstallSteps";
import { useInstall } from "@/lib/install";
import { useOnboarding, useReplayCount } from "@/lib/onboarding";
import { cn } from "@/lib/utils";

type Slide = { id: string; title: string; text: string };

// Screenshots live in public/onboarding/<id>-light.png and <id>-dark.png (see scripts/screenshots.mjs).
const SLIDES: Slide[] = [
  {
    id: "log",
    title: "Log what you did",
    text: "On the Today tab, add an event with a name, a start and end time, and a category. It takes a few seconds.",
  },
  {
    id: "ai",
    title: "Or just describe your day",
    text: 'Tap "Log with AI", type or paste what you did, check the events it suggests, and add them in one go.',
  },
  {
    id: "goals",
    title: "Set goals",
    text: 'Aim for "at least 5 hours of Fitness a week" or "no more than 2 hours of Digital Media a day", and watch your progress.',
  },
  {
    id: "stats",
    title: "See where your time goes",
    text: "Every activity gets its own page with streaks, a heatmap and weekly totals. Reports show your balance across categories.",
  },
  {
    id: "mood",
    title: "Track your mood",
    text: "Rate each day to spot patterns. A daily reminder can nudge you to log your day.",
  },
];

const INSTALL_SLIDE: Slide = {
  id: "install",
  title: INSTALL_TITLE,
  text: INSTALL_TEXT,
};

/** The picture for a slide. Hidden if it isn't there (offline, or not added yet). */
function SlideImage({ id }: { id: string }) {
  const { resolvedTheme } = useTheme();
  const [failed, setFailed] = useState<string | null>(null);
  const src = `/onboarding/${id}-${resolvedTheme === "dark" ? "dark" : "light"}.png`;
  if (failed === src) return null;
  return (
    <img
      src={src}
      alt=""
      onError={() => setFailed(src)}
      className="w-full rounded-lg border shadow-sm"
    />
  );
}

/**
 * A short tour shown once to new accounts, and again whenever "Take the tour" is chosen in the
 * settings menu. Closing it any way counts as having seen it.
 */
export function WelcomeTour() {
  const { ready, isNew, state, markTourSeen } = useOnboarding();
  const replayCount = useReplayCount();
  const replaysAtStart = useRef(replayCount); // a replay requested before this mounted is old news
  const [open, setOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const { available: canInstall, installedThisSession } = useInstall();
  // The last step is only there when this device can add the app to its home screen and hasn't yet.
  // Stays after installing, so the step shows its "installed" message instead of vanishing.
  const slides =
    canInstall || installedThisSession ? [...SLIDES, INSTALL_SLIDE] : SLIDES;

  // First sign-in of a new account.
  const showFirstTime = ready && isNew && !state.tourSeen;
  useEffect(() => {
    if (showFirstTime) {
      setIndex(0);
      setOpen(true);
    }
  }, [showFirstTime]);

  // "Take the tour" in the settings menu.
  useEffect(() => {
    if (replayCount > replaysAtStart.current) {
      setIndex(0);
      setOpen(true);
    }
  }, [replayCount]);

  function close() {
    setOpen(false);
    markTourSeen();
  }

  const current = Math.min(index, slides.length - 1); // the install step can disappear mid-tour
  const slide = slides[current];
  const last = current === slides.length - 1;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? setOpen(true) : close())}
    >
      {/* Scrolls on short screens, so the picture can use the full width and stay readable. */}
      <DialogContent className="max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {current === 0
              ? `Welcome to Timefulness. ${slide.title}`
              : slide.title}
          </DialogTitle>
          <DialogDescription className="text-base">
            {slide.text}
          </DialogDescription>
        </DialogHeader>
        {slide.id === "install" ? (
          <InstallSteps />
        ) : (
          <SlideImage key={slide.id} id={slide.id} />
        )}
        <div className="flex justify-center gap-1.5" aria-hidden>
          {slides.map((s, i) => (
            <span
              key={s.id}
              className={cn(
                "size-1.5 rounded-full bg-muted-foreground/30",
                i === current && "bg-foreground",
              )}
            />
          ))}
        </div>
        <div className="flex items-center gap-2">
          {current > 0 ? (
            <Button variant="outline" onClick={() => setIndex(current - 1)}>
              Back
            </Button>
          ) : (
            <Button variant="ghost" onClick={close}>
              Skip
            </Button>
          )}
          <Button
            className="flex-1"
            onClick={() => (last ? close() : setIndex(current + 1))}
          >
            {last ? "Get started" : "Next"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
