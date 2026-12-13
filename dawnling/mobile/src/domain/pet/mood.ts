// The mood engine (spec 4.7, 8.8). Mood is chosen by rule on the device, never by the model: this is the one
// place a `PetMood` is produced, and the set is closed with no negative member, so no rule here and no model
// output can reach a sad, angry, sick, lonely, scared, hungry or disappointed creature (I-CLOSED).
//
// `selectMood` evaluates the ten rules of 8.8 in order and returns the first that matches AND that the
// read-the-room caps of 4.7 allow. A rule whose mood is capped does not fire; evaluation simply moves on, so a
// held celebration or a withheld hop falls through to whatever the quieter rules below it say.
// Pure: no react, react-native or expo import.
import type { IsPoseStatic, SelectMood, SelectMoodInput } from '@/contracts/ports/rules';
import type { MoodReport, PetMood, SafetyFlags } from '@/contracts/types';

/** 4.7 `playful`: "20 s idle on Home on an okay-or-better day". */
export const IDLE_PLAYFUL_AFTER_SECONDS = 20;
/** "Okay-or-better": a day the user has rated at least okay. An unrated day is not assumed to be one. */
const OKAY_OR_BETTER: readonly MoodReport[] = ['okay', 'bright', 'glowing'];
/** 8.8 rule 2: the lowest and second-lowest moods. */
const LOW_MOODS: readonly MoodReport[] = ['stormy', 'cloudy'];
/** 4.7 read-the-room: the lowest mood caps energy at a static `proud`. */
const LOWEST_MOOD: MoodReport = 'stormy';

/**
 * 4.7 "Read-the-room cap", second sentence: while `softLanding`, `gentleDay`, `crisisActive`, `intoxicated`
 * or `paused` is active. Each `*Until` flag is non-null only while it is active (contracts, ports/rules.ts),
 * so no clock is needed here.
 */
export function quietFlagActive(flags: SafetyFlags): boolean {
  return (
    flags.softLandingUntil !== null ||
    flags.gentleDayUntil !== null ||
    flags.crisisActiveUntil !== null ||
    flags.intoxicatedUntil !== null ||
    flags.paused
  );
}

/** A read-the-room cap is active: a quiet flag, or today's reported mood is the lowest (4.7, R-CER-2). */
export function energyCapped(flags: SafetyFlags, todayMood: MoodReport | null): boolean {
  return quietFlagActive(flags) || todayMood === LOWEST_MOOD;
}

/**
 * The contract's `IsPoseStatic`, exactly as ports/rules.ts states it and as the contract fake answers: true
 * while a read-the-room cap is active, or while `stopPraiseBlocked` holds (R-REACT-1: the check-in reaction
 * is a static `proud`).
 *
 * IT DOES NOT KNOW WHICH MOOD IS BEING DRAWN, so it is the answer for the poses the caps make static and for
 * nothing else. `stopPraiseBlocked` is true every day for every withdrawal-risk user and for everyone in
 * tracking or getting-ready mode: passing this value straight to `buildView` as `reducedMotion` would also
 * stop the `content` bob and blink for them and turn the SOS pacer (`calm_breathing`) into its still pose.
 * Use `isPoseStaticForMood` (below) for what goes into `reducedMotion`.
 */
export const isPoseStatic: IsPoseStatic = ({ flags, todayMood }) => flags.stopPraiseBlocked || energyCapped(flags, todayMood);

/**
 * Whether THIS mood must be drawn as its static pose right now. This is `isPoseStatic` narrowed by the mood
 * that is about to be drawn, which is what spec 4.7, R-REACT-1 and R-PAUSE-3 actually ask for:
 *
 *   proud                   static under a read-the-room cap (4.7: "`proud` uses its static pose"; lowest
 *                           mood: "nothing above a static `proud`") and while `stopPraiseBlocked` (R-REACT-1)
 *   celebrating, joyful     static under a cap. `selectMood` never returns them there (R-CER-2, R-SL-4); if
 *                           another source ever asks for one, it is drawn without its jump or hops
 *   playful                 static on a lowest-mood day only (again never returned there). Under the five
 *                           quiet flags a `playful` is user-started, which 4.7 and R-SL-5 keep on
 *   content, sleepy         static while paused (R-PAUSE-3: "a static `content` pose, or `sleepy`")
 *   listening, concerned_loving, calm_breathing
 *                           never made static by a flag: the SOS pacer runs for everyone (R-PAUSE-2)
 *
 * What a screen passes to `buildView`:
 *   reducedMotion: osReduceMotion || calmVisuals || IS_E2E || isPoseStaticForMood({ mood, flags, todayMood })
 */
export function isPoseStaticForMood({ mood, flags, todayMood }: { mood: PetMood; flags: SafetyFlags; todayMood: MoodReport | null }): boolean {
  switch (mood) {
    case 'proud':
      return isPoseStatic({ flags, todayMood });
    case 'celebrating':
    case 'joyful':
      return energyCapped(flags, todayMood);
    case 'playful':
      return todayMood === LOWEST_MOOD;
    case 'content':
    case 'sleepy':
      return flags.paused;
    case 'listening':
    case 'concerned_loving':
    case 'calm_breathing':
      return false;
  }
}

function minutesOf(time: string): number | null {
  const match = /^(\d{1,2}):(\d{2})$/.exec(time);
  if (match === null) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) return null;
  return hours * 60 + minutes;
}

/** Local time inside the user's quiet hours: from `from` up to, not including, `to`, across midnight when `from` is later. */
export function inQuietHours(localTime: string, quietHours: { from: string; to: string }): boolean {
  const now = minutesOf(localTime);
  const from = minutesOf(quietHours.from);
  const to = minutesOf(quietHours.to);
  if (now === null || from === null || to === null || from === to) return false;
  return from < to ? now >= from && now < to : now >= from || now < to;
}

export const selectMood: SelectMood = (input: SelectMoodInput): PetMood => {
  const { flags, activeFlow, flowReports, todayMood, lastEvent } = input;
  const capped = energyCapped(flags, todayMood);
  const quiet = inQuietHours(input.localTime, input.quietHours);

  // 1. Pacer running: the safety calm outranks everything.
  if (input.pacerRunning) return 'calm_breathing';

  // 2. The lapse flow or a crisis follow-up; or, inside an OPEN check-in, a strong craving or a stormy or
  //    cloudy mood just reported; or a drink or over-plan day just disclosed in the open check-in or in Talk
  //    (4.7). `flowReports` is scoped to the open flow, so nothing reported earlier today keeps this pose
  //    once the flow has closed. Opening SOS is not a trigger.
  if (activeFlow === 'lapse' || activeFlow === 'crisis_follow_up') return 'concerned_loving';
  if (activeFlow === 'check_in' && (flowReports.craving === 'strong' || (flowReports.mood !== null && LOW_MOODS.includes(flowReports.mood)))) {
    return 'concerned_loving';
  }
  if ((activeFlow === 'check_in' || activeFlow === 'talk') && flowReports.drinkDisclosed) return 'concerned_loving';

  // R-PAUSE-3: Home while paused shows a static `content` pose, or `sleepy` in quiet hours. Nothing else.
  if (flags.paused && activeFlow === 'none') return quiet ? 'sleepy' : 'content';

  // 3. Ceremony peak, when R-CER-2 allows it (no quiet flag, mood not the lowest) and, for a stretch ceremony,
  //    `stopPraiseBlocked` is false.
  if (!capped) {
    if (lastEvent === 'trail_ceremony_peak') return 'celebrating';
    if (lastEvent === 'stretch_ceremony_peak' && !flags.stopPraiseBlocked) return 'celebrating';
  }

  // 4. A recovery action or an honest disclosure just completed. Allowed under every cap (as its static pose).
  if (lastEvent === 'recovery_action_done' || lastEvent === 'disclosure_done') return 'proud';

  // 5. First open after 72 h away, until the pet is tapped: napping. This comes before the return greeting.
  if (input.nappingUntilTapped) return 'sleepy';

  // 6. A goal day just credited (never while `stopPraiseBlocked`), the return greeting right after the wake
  //    tap, or a user-logged win. Hops are disallowed under a cap.
  if (!capped) {
    if (lastEvent === 'goal_day_credited' && !flags.stopPraiseBlocked) return 'joyful';
    if (lastEvent === 'return_greeting' || lastEvent === 'user_win') return 'joyful';
  }

  // 7. The user touched the pet, or a Bond level-up. Play the user starts stays on in SOS and under the five
  //    quiet flags (4.7 "unless the user starts it"; R-SL-5), but not on a lowest-mood day: 4.7 allows
  //    "nothing above a static `proud`" there and carves nothing out, so a touch falls through to the quieter
  //    rules below (the rig's touch clip, which is not a mood, still answers it). A Bond level-up is
  //    automatic, so it never plays under a cap or in SOS.
  if (input.userTouched && todayMood !== LOWEST_MOOD) return 'playful';
  if (lastEvent === 'bond_level_up' && !capped && activeFlow !== 'sos') return 'playful';

  // 8. Inside quiet hours.
  if (quiet) return 'sleepy';

  // 9. A check-in question or the Talk input is focused, or a reply is pending.
  if (input.inputFocused || input.replyPending) return 'listening';

  // 4.7: twenty idle seconds on Home on an okay-or-better day. Automatic play is the lowest-ranked trigger:
  // it never interrupts sleep or listening, and never happens under a cap.
  if (
    activeFlow === 'none' && !capped && todayMood !== null && OKAY_OR_BETTER.includes(todayMood) &&
    Number.isFinite(input.idleSeconds) && input.idleSeconds >= IDLE_PLAYFUL_AFTER_SECONDS
  ) {
    return 'playful';
  }

  // 10. Otherwise.
  return 'content';
};

/**
 * The poses an AUTOMATIC source (an arrival vignette) may use right now: the same caps as `selectMood`.
 * Under a cap, or while `stopPraiseBlocked`, nothing livelier than a static `proud` is used.
 */
export function automaticPoseAllowed(pose: PetMood, flags: SafetyFlags, todayMood: MoodReport | null): boolean {
  if (pose === 'celebrating' || pose === 'joyful') return !energyCapped(flags, todayMood) && !flags.stopPraiseBlocked;
  if (pose === 'playful') return !energyCapped(flags, todayMood);
  return true;
}
