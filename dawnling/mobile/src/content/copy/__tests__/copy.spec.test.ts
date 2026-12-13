// Where the spec quotes copy, the files use it verbatim. One test per rule id or spec passage; each reads the
// key a feature screen reads. ([DRAFT-CLIN] wording of the clinician-first pathway is domain-safety's, in
// content/safety/copy/.)
import {
  BREAK_LENGTHS, GOAL_MODE_ORDER, KEEPSAKE_TITLES, PAUSE_OPTIONS_DAYS, SOS_TOOLS, SPECIES_ORDER, STRETCH_KEEPSAKES, TRAIL_KEEPSAKES,
} from '@/contracts/constants';
import { HOME_CARD_PRIORITY } from '@/contracts/defaults';
import { HELP_TOPICS, KIT_LEARN_TOPICS, KIT_SECTIONS, YOU_ROWS } from '@/contracts/routes';
import type { AiUnavailableReason, ExportOutcome, ReportOutcome, RestoreOutcome } from '@/contracts/ports/services';
import type { Craving, FactCategory, Keepsake, KeepsakeKind, MoodReport, TriggerTag, UiIntent } from '@/contracts/types';

import { SPECIES_DECKS } from '../../lines';
import { milestoneCopy } from '../../milestones';
import { SKILL_CARD_LIST } from '../../skills';
import {
  FEATURE_COPY, aboutContactRow, allCopyFiles, arrivedWithCaption, copyTexts, countForm, cutBackStillYoursRows, disclosuresCopy, fillSlots, hatchCatchUpLine,
  keepsakeTitle, stillYoursRows, stretchCaption, uiCopy,
} from '..';

const { ceremony, checkin, haven, help, home, journey, kit, lapse, memory, onboarding, reflection, returning, settings, shelf, shell, sos, talk } = FEATURE_COPY;

const TRIGGERS: readonly TriggerTag[] = ['stress', 'social', 'celebration', 'boredom', 'time_of_day', 'out_of_nowhere', 'other'];
const MOODS: readonly MoodReport[] = ['stormy', 'cloudy', 'okay', 'bright', 'glowing'];
const CRAVINGS: readonly Craving[] = ['none', 'some', 'strong'];
const UNIT_LABELS = ['standard drink', 'unit'];

const keys = (group: object): string[] => Object.keys(group).sort();
/** Every string of a group, one per line: what the user can read there (keys left out). */
const words = (group: Parameters<typeof copyTexts>[0]): string =>
  copyTexts(group)
    .map(({ text }) => text)
    .join('\n');
const sorted = (values: readonly string[]): string[] => [...values].sort();
/** Every string of the general set (everything but disclosures.json), with its file and key path. */
const GENERAL_TEXTS = allCopyFiles()
  .filter((entry) => entry.set === 'general')
  .flatMap(({ file, content }) => copyTexts(content).map(({ path, text }) => ({ where: `${file}#${path}`, text })));
/** A text as bare lower-case words, so two wordings can be compared whatever their punctuation. */
const bareWords = (text: string): string[] => text.toLowerCase().replace(/’/g, "'").match(/[a-z0-9']+/g) ?? [];
/** The number 0 standing on its own ("0 days", ": 0"), not the 0 of 10 or 30. */
const STANDALONE_ZERO = /\b0\b/;

describe('3.1 onboarding (onboarding.json)', () => {
  it('step 1: the promise line and the two buttons', () => {
    expect(onboarding.welcome).toEqual({
      promise: 'Private by default. No judgment. Nothing you do here can hurt your companion.',
      start: 'Start',
      restore: 'Restore my companion',
    });
  });

  it('10.10: the age-gate line says what is kept, on the gate and on the re-check', () => {
    const line = "We don't keep your date of birth. If you're under the local age for buying alcohol, we keep only the month you reach it.";
    expect(onboarding.ageRegion.dobNotice).toBe(line);
    expect(onboarding.ageRecheck.dobNotice).toBe(line);
    expect(onboarding.ageRegion.months).toHaveLength(12);
  });

  it('10.9, 13.1: the line beside the country picker claims only what holds with AI replies on', () => {
    // The chosen country or state IS sent to our server once AI replies are on, so neither line may say that
    // no location is collected: only that the phone's location is not used.
    const promise = "We don't use your phone's location. You choose the country yourself.";
    expect(onboarding.ageRegion.regionWhy).toBe(`Your country sets the helpline numbers, the units and the guidance you see. ${promise}`);
    expect(settings.region.note).toBe(`Changing this updates the helpline numbers, the units and the guidance you see. ${promise}`);
    // The only other string about location repeats the consent screen, which limits its promise to the precise one.
    const aboutLocation = GENERAL_TEXTS.filter(({ text }) => /\blocation\b/i.test(text));
    expect(aboutLocation.map(({ where }) => where).sort()).toEqual([
      'content/copy/onboarding.json#ageRegion.regionWhy',
      'content/copy/settings.json#privacy.whatLeaves.never',
      'content/copy/settings.json#region.note',
    ]);
    expect(disclosuresCopy.aiConsent.neverSent.startsWith(settings.privacy.whatLeaves.never)).toBe(true);
    expect(settings.privacy.whatLeaves.never).toContain('your precise location');
    for (const { text } of GENERAL_TEXTS) expect(text).not.toMatch(/\b(?:don't|do not|never) (?:collect|store|keep|send|share) (?:your |any )?(?:location|country|state|region)\b/i);
  });

  it('10.10: the under-18 screen', () => {
    expect(`${onboarding.under18.title} ${onboarding.under18.body}`).toBe(
      "This app is for adults. If drinking — yours or someone else's — is worrying you, talking to an adult you trust is a good first step."
    );
  });

  it('step 6: the first-win card', () => {
    expect(onboarding.safetyResult.firstWin).toBe("+2 Roots — for answering honestly. Your companion's pod is already warm.");
  });

  it('step 7: a card for each of the five goal modes, and "you can change this any time"', () => {
    expect(keys(onboarding.goal.modes)).toEqual(sorted(GOAL_MODE_ORDER));
    expect(onboarding.goal.changeAnyTime).toBe('You can change this any time.');
  });

  it('step 8 and 5.6: the last-drink question and its five answers', () => {
    expect(onboarding.lastDrink.question).toBe('When did you last have a drink?');
    expect(onboarding.lastDrink.answers).toEqual({
      today: 'Today',
      yesterday: 'Yesterday',
      pick: 'Pick a date',
      notSure: 'Not sure',
      ratherNotSay: 'Rather not say',
    });
  });

  it('step 10: a temperament and two sample lines per species, each a line of that species\' arrival deck', () => {
    expect(keys(onboarding.choose.species)).toEqual(sorted(SPECIES_ORDER));
    expect(onboarding.choose.peek).toBe('Peek at how it grows');
    for (const species of SPECIES_ORDER) {
      const { samples, temperament } = onboarding.choose.species[species];
      expect(temperament.length).toBeGreaterThan(0);
      expect(samples).toHaveLength(2);
      const arrival = SPECIES_DECKS[species].arrival.map((line) => line.text);
      for (const sample of samples) expect(arrival).toContain(sample);
    }
  });

  it('step 11 and 4.3: Hatch, and the catch-up card', () => {
    expect(onboarding.hatch.hatchButton).toBe('Hatch');
    expect(onboarding.hatch.catchUp).toBe('You arrived with {n} days. They count.');
  });

  it('4.3 against 10.12: the catch-up card is filled for a user without the flag and is not shown to a withdrawal-risk user', () => {
    expect(hatchCatchUpLine(12, false)).toBe('You arrived with 12 days. They count.');
    expect(hatchCatchUpLine(6, false)).toBe('You arrived with 6 days. They count.');
    // A withdrawal-risk user's stop is never counted or rewarded: no card, and no other wording in its place.
    for (const days of [2, 6, 12, 20, 3650]) expect(hatchCatchUpLine(days, true)).toBeNull();
    // The string has no singular form, and the montage needs six days: never "1 days", never a fraction or a zero.
    for (const days of [0, 1, -3, 6.5, Number.NaN]) expect(hatchCatchUpLine(days, false)).toBeNull();
    const shown = hatchCatchUpLine(20, false);
    expect(shown).not.toMatch(/[{}]/);
  });

  it('step 13: the first check-in, and the acknowledgement when the last drink was today', () => {
    expect(onboarding.firstCheckIn.question).toBe('How is today so far?');
    expect(onboarding.firstCheckIn.answers).toEqual({ af: 'No alcohol so far', drank: "I've had a drink today", ratherNotSay: 'Rather not say' });
    expect(onboarding.firstCheckIn.alreadyTold).toBe("You've told me you had a drink today. Thanks for being straight with me.");
    expect(onboarding.firstCheckIn.reward).toBe('+2 Roots for checking in');
  });

  it('step 14: the notification primer', () => {
    expect(onboarding.notifyPrimer.line).toBe('Want a note from me now and then? Once a day at most, and I never nag.');
    expect(onboarding.notifyPrimer.yes).toBe('Yes, pick a time');
    expect(onboarding.notifyPrimer.notNow).toBe('Not now');
    // The same primer comes back later as a deferred Home prompt.
    expect(home.prompts.notify_primer).toEqual({ line: onboarding.notifyPrimer.line, yes: onboarding.notifyPrimer.yes, notNow: onboarding.notifyPrimer.notNow });
  });

  it('R-IMP-1: a message for every restore outcome, and the readable copy is refused with a plain explanation', () => {
    const reasons: Exclude<RestoreOutcome, { ok: true }>['reason'][] = [
      'not_empty', 'age_gate_required', 'readable_copy', 'wrong_passphrase', 'invalid_file', 'newer_schema', 'failed',
    ];
    expect(keys(onboarding.restore.results)).toEqual(sorted(['ok', ...reasons]));
    expect(onboarding.restore.results.readable_copy).toContain("can't be restored");
    // Nothing is written on a refusal, and the message says so.
    for (const reason of ['not_empty', 'invalid_file', 'failed'] as const) expect(onboarding.restore.results[reason]).toContain('othing on this phone was changed');
  });

  it('R-IMP-2: the restore screen says what starts fresh after an import', () => {
    const changed = onboarding.restore.changed.join(' ');
    for (const word of ['AI replies', 'Notes', 'app lock', 'pause', 'safety check']) expect(changed).toContain(word);
  });

  it('R-AGE-3: the age re-check has [Continue] and [I\'d rather not say]', () => {
    expect(onboarding.ageRecheck.continue).toBe('Continue');
    expect(onboarding.ageRecheck.refuse).toBe("I'd rather not say");
  });
});

describe('6.3 Home (home.json)', () => {
  it('5.1: the hero number and the secondary line, by row', () => {
    expect(home.hero.shownUp.other).toBe("{n} days you've shown up");
    expect(home.secondary.checkInsThisWeek).toBe('Check-ins this week: {n}');
    expect(home.hero.allTogether.other).toBe('{n} alcohol-free days, all together');
    expect(home.secondary.thisStretch.other).toBe('This stretch: {k} days');
    expect(home.secondary.breakDay).toBe('· day {k} of {length}');
    expect(home.secondary.toConfirm).toBe('· {p} to confirm');
    expect(home.hero.onPlan.other).toBe('{n} days on plan, all together');
    expect(home.secondary.cutBackWeek.other).toBe('This week: {used} of {budget} {units} · {d} dry days');
    expect(home.secondary.tracking).toBe('Alcohol-free in the last 30: {k} of {known}');
    expect(home.secondary.softLanding).toBe("This stretch starts whenever you're ready.");
  });

  it('5.1, 3.5: an empty stretch reads "This stretch starts today", never a bare zero', () => {
    expect(home.stretchStartsToday).toBe('This stretch starts today');
    expect(home.secondary.thisStretch.zero).toBe('This stretch starts today');
    expect(home.hero.thisStretch.zero).toBe('This stretch starts today');
    expect(returning.startFresh.home).toBe('This stretch starts today');
    expect(journey.counters.thisStretchZero).toBe('This stretch starts today');
    for (const zero of [home.hero.allTogether.zero, home.hero.onPlan.zero]) expect(zero).not.toMatch(/\{n\}|\b0\b/);
  });

  it('3.2 step 9, 11.1: the done state and the cap line', () => {
    expect(home.done).toBe("That's everything for today. Go live your day.");
    expect(home.capReached).toBe('Rest counts too.');
    expect(checkin.done.line).toBe(home.done);
  });

  it('6.1, 6.3: the buttons', () => {
    expect(home.checkIn).toBe('Check in');
    expect(home.sos).toBe('I need a moment');
    expect(home.pet.sayHello).toBe('Say hello');
    expect(home.growthRing.howGrows).toBe('How {name} grows');
  });

  it('6.3: a group for every kind of card in the slot, and for the held ceremony', () => {
    expect(keys(home.cards)).toEqual(sorted([...HOME_CARD_PRIORITY, 'held_ceremony']));
    expect(home.cards.pending_confirmation.title.other).toBe('+{p} days to confirm');
  });

  it('R-FLAG-4: the follow-up card reveals nothing, in both openings', () => {
    expect(home.cards.crisis_follow_up).toEqual({
      opening: 'How are you doing now?',
      requestedOpening: 'Checking in, as you asked.',
      okay: "I'm okay for now",
      struggling: 'Still struggling',
      notNow: 'Not now',
    });
  });

  it('R-CER-2: a held ceremony waits behind "I kept something for you"', () => {
    expect(home.cards.held_ceremony.title).toBe('I kept something for you');
    expect(ceremony.held.card).toBe('I kept something for you');
  });

  it('R-SL-3: the link that ends a soft landing', () => {
    expect(home.readyForUsual).toBe('Ready for the usual again');
  });

  it('R-PAUSE-3: the single line while paused, with and without a date, and [Resume]', () => {
    expect(home.paused).toEqual({ until: 'Paused until {date}. Everything here keeps.', open: 'Paused. Everything here keeps.', resume: 'Resume' });
    expect(settings.privacy.pause.pausedUntil).toBe(home.paused.until);
    expect(settings.privacy.pause.paused).toBe(home.paused.open);
  });

  it('R-T5: the clock question', () => {
    expect(home.clock.question).toBe('Is today {date}?');
    expect(home.clock.yes).toBe('Yes');
    expect(home.clock.fix).toBe('No, fix my clock');
  });

  it('R-VER-1: the update banner, and the same words as the reason AI is unavailable', () => {
    expect(home.updateBanner.text).toBe('Update the app to get AI replies back.');
    expect(settings.ai.unavailable.update_needed).toBe(home.updateBanner.text);
  });

  it('R-LOG-5: the one-time integrity notice says nothing was deleted', () => {
    expect(home.integrityNotice.body).toContain('not deleted');
  });

  it('5.7: the tonight-plan follow-up, on Home and in the check-in', () => {
    expect(home.cards.plan_follow_up.question).toBe("You planned: '{plan}'. How did it go?");
    expect(home.cards.plan_follow_up.answers).toEqual({ kept: 'Kept to it', partly: 'Partly', not_this_time: 'Not this time' });
    expect(checkin.planFollowUp).toEqual(home.cards.plan_follow_up);
  });
});

describe('3.2 check-in (checkin.json)', () => {
  it('tap 1: the three answers, and "so far" for a report about today', () => {
    expect(checkin.day.af).toBe('Alcohol-free');
    expect(checkin.day.drank).toBe('I drank');
    expect(checkin.day.skip).toBe('Skip for now');
    expect(checkin.day.afSoFar).toBe('Alcohol-free so far');
    expect(checkin.day.drinkingNow).toBe("I'm drinking right now");
  });

  it('R-T3: the one-tap row for yesterday, "And yesterday?" and "You\'ve already told me about {day}"', () => {
    expect(checkin.day.yesterdayRow).toEqual({ question: 'Yesterday — alcohol-free to the end?', yes: 'Yes', notQuite: 'Not quite' });
    expect(checkin.day.andYesterday).toBe('And yesterday?');
    expect(checkin.day.alreadyTold).toBe("You've already told me about {day}");
    expect(checkin.day.update).toBe('Update');
    expect(keys(checkin.day.dayWords)).toEqual(['today', 'yesterday']);
  });

  it('taps 2 and 3: five moods with words, three craving levels', () => {
    expect(checkin.mood.words).toEqual({ stormy: 'Stormy', cloudy: 'Cloudy', okay: 'Okay', bright: 'Bright', glowing: 'Glowing' });
    expect(keys(checkin.mood.words)).toEqual(sorted(MOODS));
    expect(checkin.craving.words).toEqual({ none: 'None', some: 'Some', strong: 'Strong' });
    expect(keys(checkin.craving.words)).toEqual(sorted(CRAVINGS));
    expect(journey.calendar.dayDetail.moodWords).toEqual(checkin.mood.words);
    expect(journey.calendar.dayDetail.cravingWords).toEqual(checkin.craving.words);
  });

  it('step 6: the reward is stated plainly', () => {
    expect(checkin.reaction.reward).toBe('+2 Roots for checking in');
    expect(checkin.reaction.landsTomorrow).toBe('+3 lands tomorrow, once today is done');
  });

  it('R-REACT-3: the plain acknowledgement while a crisis is active', () => {
    expect(checkin.reaction.logged).toBe('Logged.');
  });

  it('step 7: "Want to tell someone?"', () => {
    expect(checkin.tellSomeone.question).toBe('Want to tell someone?');
  });

  it('11.3: Three breaths, word for word across its lines', () => {
    expect(`${checkin.threeBreaths.in} ${checkin.threeBreaths.out}`).toBe('In with {pet}… 2, 3, 4. And out… 2, 3, 4, 5, 6.');
    expect(checkin.threeBreaths.end).toBe("That's it.");
  });

  it('10.5: the two headings of the body check', () => {
    expect(checkin.bodyCheck.emergencyHeading).toBe('Emergency signs');
    expect(checkin.bodyCheck.milderHeading).toBe('Milder signs');
    expect(onboarding.bodyCheck).toEqual(checkin.bodyCheck);
  });
});

describe('8.6 ceremonies (ceremony.json) and /haven (haven.json)', () => {
  it('R-KEEP-2: the one neutral line for a quiet keepsake', () => {
    expect(ceremony.quiet.line).toBe('A keepsake for the shelf.');
  });

  it('4.7: a held celebration', () => {
    expect(ceremony.held.line).toBe("I'm keeping this for when you feel like it.");
  });

  it('4.5: the first Trail structure arrives at one show-up day, so its line has a singular', () => {
    const line = (n: number): string => fillSlots(countForm(n, ceremony.trail.structure), { structure: 'Door lantern', n });
    expect(line(1)).toBe('Door lantern, for 1 day of showing up');
    expect(line(3)).toBe('Door lantern, for 3 days of showing up');
    // The same words as the milestone copy, so the ceremony and the keepsake never disagree.
    expect(ceremony.trail.structure.one).toBe(`{structure}, for ${milestoneCopy.trail.showUpDays.one}`);
    expect(ceremony.trail.structure.other).toBe(`{structure}, for ${milestoneCopy.trail.showUpDays.other}`);
  });

  it('11.2: "Plan something kind for tomorrow.", "A mark that stays." and the Way Back lantern (5.5)', () => {
    expect(ceremony.stretch.planKind).toBe('Plan something kind for tomorrow.');
    expect(ceremony.mark.line).toBe('A mark that stays.');
    expect(ceremony.wayBack.lantern).toBe("The door lantern never went out. This one's new.");
  });

  it('4.3: "How {name} grows", the five sentences, and the replacement for the third', () => {
    expect(haven.howGrows.title).toBe('How {name} grows');
    expect(haven.howGrows.rules.join(' ')).toBe(
      'Your companion grows when you show up. Checking in honestly always counts — whatever the answer. Days that go to plan count a bit more. Using a tool or reaching out counts too. Nothing here can ever shrink.'
    );
    expect(haven.howGrows.everyDayCounts).toBe('Every day you log honestly counts the same, whatever you logged.');
    expect(keys(haven.howGrows.stageVerbs)).toEqual(['1', '2', '3', '4', '5']);
  });

  it('4.8, 4.9: an unlock condition for a stage, show-up days and a Bond level', () => {
    expect(keys(haven.unlocks.conditions)).toEqual(['bondLevel', 'showUpDays', 'stage']);
    expect(keys(haven.unlocks.kinds)).toEqual(sorted(['wearable', 'decor', 'idle_animation', 'touch_response', 'palette', 'title']));
  });
});

describe('5.3 lapse flow (lapse.json)', () => {
  it('step 1: thanks, and the optional amount row', () => {
    expect(lapse.thanks.reward).toBe('+2 Roots — for telling me.');
    expect(lapse.thanks.amountQuestion).toBe('About how much? (You can skip this.)');
    expect(lapse.thanks.ratherNotSay).toBe('Rather not say');
  });

  it('step 3: "What\'s still yours", its list and its footer', () => {
    expect(lapse.stillYours.title).toBe("What's still yours");
    expect(lapse.stillYours.items.companion).toBe('{name} — stage {n}, exactly as before');
    expect(lapse.stillYours.items.marks).toBe('Marks: {m} of 9');
    expect(lapse.stillYours.items.haven).toBe('Your Haven and every keepsake');
    expect(lapse.stillYours.items.longest.other).toBe('Longest stretch: {x} days');
    expect(lapse.stillYours.items.allTogether).toBe('All-together alcohol-free days: {y}');
    expect(lapse.stillYours.footer).toBe("One thing changes: this stretch starts again whenever you're ready.");
    expect(lapse.stillYours.longChapter).toBe('{x} days happened. They are yours for good.');
  });

  it('step 3: the filled list is the spec\'s, in its order', () => {
    expect(stillYoursRows({ name: 'Pebb', stage: 2, marks: 3, longest: 12, allTogether: 20 })).toEqual([
      'Pebb — stage 2, exactly as before',
      'Marks: 3 of 9',
      'Your Haven and every keepsake',
      'Longest stretch: 12 days',
      'All-together alcohol-free days: 20',
    ]);
    expect(stillYoursRows({ name: 'Pebb', stage: 1, marks: 1, longest: 1, allTogether: 1 })).toEqual([
      'Pebb — stage 1, exactly as before',
      'Marks: 1 of 9',
      'Your Haven and every keepsake',
      'Longest stretch: 1 day',
      'All-together alcohol-free days: 1',
    ]);
    expect(cutBackStillYoursRows({ name: 'Sola', stage: 3, marks: 4, onPlan: 17 })).toEqual([
      'Sola — stage 3, exactly as before',
      'Marks: 4 of 9',
      'Your Haven and every keepsake',
      'Days on plan, all together: 17',
    ]);
  });

  it('step 3, "no zero": a drink reported in the first days shows no row with a 0 in it', () => {
    // 5.8 Example 1: on the install day all-together and longest are both 0, and no mark is filled.
    const firstDays = stillYoursRows({ name: 'Pebb', stage: 1, marks: 0, longest: 0, allTogether: 0 });
    expect(firstDays).toEqual(['Pebb — stage 1, exactly as before', 'Your Haven and every keepsake']);
    expect(cutBackStillYoursRows({ name: 'Pebb', stage: 1, marks: 0, onPlan: 0 })).toEqual(['Pebb — stage 1, exactly as before', 'Your Haven and every keepsake']);
    // Whatever mix of counts has started, no rendered row carries a standalone 0 and no slot is left open.
    const counts = [0, 1, 2, 10, 30, 100];
    for (const marks of [0, 1, 9]) {
      for (const longest of counts) {
        for (const allTogether of counts) {
          const rows = [
            ...stillYoursRows({ name: 'Pebb', stage: 1, marks, longest, allTogether }),
            ...cutBackStillYoursRows({ name: 'Pebb', stage: 1, marks, onPlan: allTogether }),
          ];
          for (const row of rows) {
            expect(row).not.toMatch(STANDALONE_ZERO);
            expect(row).not.toMatch(/[{}]/);
          }
          expect(rows.filter((row) => row.startsWith('Longest stretch'))).toHaveLength(longest === 0 ? 0 : 1);
          expect(rows.filter((row) => row.startsWith('All-together'))).toHaveLength(allTogether === 0 ? 0 : 1);
          expect(rows.filter((row) => row.startsWith('Marks'))).toHaveLength(marks === 0 ? 0 : 2);
        }
      }
    }
    // The check itself is live: the rows these lists are built from would show a zero if filled by hand.
    expect(fillSlots(countForm(0, lapse.stillYours.items.longest), { x: 0 })).toMatch(STANDALONE_ZERO);
    expect('Marks: 10 of 9').not.toMatch(STANDALONE_ZERO);
    expect('Longest stretch: 30 days').not.toMatch(STANDALONE_ZERO);
  });

  it('step 3: a companion name is shown as typed, braces and all', () => {
    expect(stillYoursRows({ name: '{x}', stage: 1, marks: 0, longest: 0, allTogether: 0 })[0]).toBe('{x} — stage 1, exactly as before');
  });

  it('cut-back runs in a lower key, with no chapter language', () => {
    expect(lapse.cutBack.title).toBe('What would make tomorrow easier?');
    expect(words(lapse.cutBack)).not.toMatch(/stretch|chapter/i);
  });

  it('step 4: the debrief, its three buttons and seven chips; never "why did you"', () => {
    expect(lapse.debrief.choices).toEqual({ now: 'Now', tomorrow: 'Tomorrow', 'no-thanks': 'No thanks' });
    expect(lapse.debrief.whatWasGoingOn).toBe('What was going on?');
    expect(lapse.debrief.chips).toEqual({
      stress: 'stress',
      social: 'social',
      celebration: 'celebration',
      boredom: 'boredom',
      time_of_day: 'time of day',
      out_of_nowhere: 'out of nowhere',
      other: 'other',
    });
    expect(keys(lapse.debrief.chips)).toEqual(sorted(TRIGGERS));
    expect(lapse.debrief.whatMightHelp).toBe('What might help next time?');
    expect(words(lapse).toLowerCase()).not.toContain('why did you');
  });

  it('step 5: one small kind thing, with "stay with someone" to take the place of "sleep"', () => {
    expect(lapse.kindThing.question).toBe('One small kind thing for tonight?');
    expect(lapse.kindThing.chips).toEqual({ water: 'water', food: 'food', sleep: 'sleep', text_someone: 'text someone', stay_with_someone: 'stay with someone' });
  });

  it('step 6 and 5.4: the close, and a choice offered', () => {
    expect(lapse.close.line).toBe("I'm right here, same as yesterday.");
    expect(lapse.companionOffer.question).toBe('Company, or an idea?');
  });

  it('nothing in the flow reads as failure: no zero, no "lost", no "reset", no "broken"', () => {
    expect(words(lapse).toLowerCase()).not.toMatch(/\blost\b|\breset\b|\bbroken\b|\bfail|\bzero\b/);
  });
});

describe('3.3 SOS and 11.3 coping scripts (sos.json)', () => {
  it('the first screen: no duration is promised', () => {
    expect(sos.entry.line).toBe("I'm here. Urges build, peak and pass.");
    expect(sos.entry.ratingQuestion).toBe('How strong is it?');
    expect(sos.entry.firstUse).toBe('Urges build, peak and pass. How long that takes varies from person to person.');
    expect(words(sos.entry)).not.toMatch(/\d+ (minutes|seconds)/);
  });

  it('the fixed chrome', () => {
    expect(sos.title).toBe('I need a moment');
    expect(sos.chrome.crisisLine).toBe('Crisis line');
    expect(sos.chrome.moreThanCraving).toBe('More than a craving?');
    expect(sos.chrome.alreadyDrank).toBe("I've already had a drink");
  });

  it('a name for each of the seven tools, and "you choose"', () => {
    expect(sos.tools.names).toEqual({
      ride_wave: 'Ride the wave',
      delay: 'Delay ten minutes',
      reasons: 'My reasons',
      reach_person: 'Reach a person',
      play_forward: 'Play it forward',
      halt: 'HALT check',
      leave_situation: 'Leave the situation',
    });
    expect(keys(sos.tools.names)).toEqual(sorted(SOS_TOOLS));
    expect(sos.tools.youChoose).toBe('You choose');
  });

  it('Ride the wave: the eight lines, in order', () => {
    expect(sos.rideWave.lines).toEqual([
      "Sit however is comfortable. You don't have to make the urge go away.",
      'Find where you feel it most — chest, throat, hands, stomach. Just notice it.',
      'Breathe in as {pet} grows… and out as {pet} settles.',
      "Urges build, peak and pass, like a wave. You're not fighting it. You're riding it.",
      'Notice if it changes: stronger, weaker, moving. Whatever it does is okay.',
      "If your mind drifts to drinking, that's normal. Come back to the breath.",
      "A little longer. You're doing the whole skill right now.",
      "That's it. Let's see where it is now.",
    ]);
  });

  it('Delay ten minutes', () => {
    expect(sos.delay.intro).toBe("Let's do just ten minutes. Nothing to decide until the timer ends.");
    expect(sos.delay.suggestions).toEqual(['A big glass of water.', 'Step outside.', 'Eat something.', 'Wash your face.', "Text someone 'hi'."]);
  });

  it('My reasons: the empty state, the same in the Kit and in the check-in', () => {
    expect(sos.reasons.empty).toBe("You haven't written any yet. Want to add one now?");
    expect(kit.reasons.empty).toBe(sos.reasons.empty);
    expect(checkin.readReason.empty).toBe(sos.reasons.empty);
  });

  it('Reach a person: the draft and the question live in ui.json; both answers are thanked with one line', () => {
    expect(uiCopy.reachPerson.smsDraft).toBe('Hey — having a rough moment. Got a few minutes to talk?');
    expect(uiCopy.reachPerson.thanks.length).toBeGreaterThan(0);
    expect(sos.reachPerson.note).toContain('never sends anything itself');
  });

  it('Play it forward: three questions, in order', () => {
    expect(sos.playForward.questions).toEqual([
      'If I drink tonight, how does the rest of the evening go?',
      'How do I feel tomorrow morning?',
      "If I don't, what does tomorrow morning look like instead?",
    ]);
  });

  it('HALT check: four lines, each its question and then the rest, word for word', () => {
    const lines = Object.values(sos.halt.items).map((item) => `${item.ask} ${item.then}`);
    expect(Object.keys(sos.halt.items)).toEqual(['hungry', 'angry', 'lonely', 'tired']);
    expect(lines).toEqual([
      'Hungry? Eat something first — anything.',
      "Angry or wound up? Move for two minutes, or write the sentence you can't say.",
      "Lonely? Text or call one person, even just 'hi'.",
      'Tired? Rest is a real answer. Can anything wait until tomorrow?',
    ]);
  });

  it('Leave the situation', () => {
    expect(sos.leaveSituation.line).toBe("It's fine to leave. You don't owe anyone an explanation.");
    expect(sos.leaveSituation.borrow).toEqual(["'Not tonight, thanks.'", "'I've got an early start.'", "'I'm heading off — good to see you.'"]);
    expect(sos.leaveSituation.also).toEqual(['Step outside for five minutes and decide from there.', 'Get something non-alcoholic in your hand.']);
  });

  it('re-rate and close: fact only, no outcome question, and the line that is always shown', () => {
    expect(sos.reRate.fact).toBe('{before} → {after}');
    expect(sos.reRate.stillLoud).toBe('Still loud. Another round, or a different tool?');
    expect(sos.close.always).toBe("If you do drink, I'm still here afterwards.");
    expect(keys(sos.close.triggers)).toEqual(sorted(TRIGGERS));
    expect(words(sos.close).toLowerCase()).not.toMatch(/did you drink|did it work/);
  });
});

describe('6.4 Help and Kit (help.json, kit.json)', () => {
  it('a name for every Help topic', () => {
    expect(keys(help.topics.names)).toEqual(sorted(HELP_TOPICS));
  });

  it('11.7: the line shown before a link leaves the app', () => {
    expect(help.linkOut).toBe("You're leaving the app. Nothing about you is sent.");
    expect(kit.learn.linkOut).toBe(help.linkOut);
  });

  it('a name for every Kit section and every signposting topic', () => {
    expect(keys(kit.sections)).toEqual(sorted(KIT_SECTIONS));
    expect(keys(kit.learn.topics)).toEqual(sorted(KIT_LEARN_TOPICS));
    expect(keys(kit.triggers)).toEqual(sorted(TRIGGERS));
  });

  it('10.11: the line over the safety plan promises nothing a region may lack', () => {
    // ZZ has a directory entry only: no crisis line and no emergency number the app can know. The screen
    // shows whatever the registry resolves; the copy above it names none of them.
    expect(kit.safetyPlan.helpAbove).toBe(`${talk.chips.helpOneTap}.`);
    expect(kit.safetyPlan.helpAbove).not.toMatch(/crisis|emergency|helpline|number/i);
  });

  it('10.11: no sentence of the general copy names a crisis line or an emergency number; only row labels and the two fallbacks do', () => {
    const naming = GENERAL_TEXTS.filter(({ text }) => /crisis line|emergency number/i.test(text)).map(({ where }) => where);
    expect(naming.sort()).toEqual([
      'content/copy/help.json#rows.crisisLine',
      'content/copy/sos.json#chrome.crisisLine',
      'content/copy/ui.json#help.anywhere',
      'content/copy/ui.json#help.dialLocalEmergency',
    ]);
    expect(help.rows.crisisLine).toBe('Crisis line');
    expect(sos.chrome.crisisLine).toBe('Crisis line');
  });

  it('10.6: the six fields of "My safety plan", keyed as SafetyPlan is', () => {
    expect(kit.safetyPlan.fields).toEqual({
      warningSigns: 'My warning signs',
      thingsThatHelp: 'Things that help me get through',
      peopleToBeAround: 'People and places that take my mind off it',
      peopleToAsk: 'People I can ask for help',
      numbersToCall: 'Numbers I can call',
      saferTonight: 'One thing that makes tonight safer',
    });
  });
});

describe('6.3 Journey, 3.4 reflection, 6.4 shelf, 3.5 and 3.6 returning', () => {
  it('5.1: the counter names', () => {
    expect(journey.counters.thisStretch).toBe('This stretch');
    expect(journey.counters.longest).toBe('Longest stretch');
    expect(journey.counters.allTogether).toBe('All-together alcohol-free days');
    expect(journey.counters.last30).toBe('Last 30 days');
    expect(journey.counters.toConfirm).toBe('· {p} to confirm');
  });

  it('R-STR-10: the fact line beside a kept number', () => {
    expect(journey.counters.logFactLine).toBe('From your log as it stands: {derived}');
  });

  it('R-STR-5: hours since the last drink are "about {h} hours", with a singular and no bare zero', () => {
    const line = (h: number): string => fillSlots(countForm(h, journey.counters.sinceLastDrink), { h });
    expect(journey.counters.sinceLastDrink.other).toBe('Since your last drink: about {h} hours');
    expect(line(5)).toBe('Since your last drink: about 5 hours');
    expect(line(1)).toBe('Since your last drink: about 1 hour');
    expect(line(0)).not.toMatch(/\d|\{h\}/);
  });

  it('5.1: the next mark and the next Trail structure read right at one day', () => {
    expect(fillSlots(countForm(1, journey.marks.next), { n: 1 })).toBe('Next mark at 1 goal day');
    expect(fillSlots(countForm(3, journey.marks.next), { n: 3 })).toBe('Next mark at 3 goal days');
    expect(fillSlots(countForm(1, journey.trailProgress.next), { structure: 'Door lantern', n: 1 })).toBe('Next: Door lantern, at 1 show-up day');
    expect(fillSlots(countForm(3, journey.trailProgress.next), { structure: 'Sprouting planter', n: 3 })).toBe('Next: Sprouting planter, at 3 show-up days');
  });

  it('R-T5: "Date unsure" and the one-tap "That was today"', () => {
    expect(journey.calendar.dateUnsure.tag).toBe('Date unsure');
    expect(journey.calendar.dateUnsure.thatWasToday).toBe('That was today');
  });

  it('3.4 step 4: the three skippable prompts', () => {
    expect(reflection.prompts.helped).toBe('What helped?');
    expect(reflection.prompts.hard).toBe('What was hard?');
    expect(reflection.prompts.tryNext).toBe('One thing to try next week');
    expect(reflection.prompts.skip).toBe('Skip');
  });

  it('3.4 step 5: keep, adjust, change', () => {
    expect([reflection.goalReview.keep, reflection.goalReview.adjust, reflection.goalReview.change]).toEqual(['Keep', 'Adjust', 'Change']);
    expect(keys(reflection.goalReview.modes)).toEqual(sorted(GOAL_MODE_ORDER));
    expect(keys(reflection.postcard.moodTrend)).toEqual(['down', 'flat', 'mixed', 'up']);
  });

  it('11.6: the heading for a diary line read a second time', () => {
    expect(reflection.contentDrop.diaryReread).toBe('From the diary, a year ago');
  });

  it('R-BRK-1: the Full Turn caption, wherever it is shown', () => {
    expect(shelf.captions.full_turn).toBe('{k} of {n} alcohol-free days');
    expect(returning.breakComplete.caption).toBe('{k} of {n} alcohol-free days');
  });

  it('R-KEEP-2, 10.12: a withdrawal-risk user\'s stretch keepsake is captioned with the neutral line and no count', () => {
    expect(shelf.captions.stretch_quiet).toBe('A keepsake for the shelf.');
    expect(shelf.captions.stretch_quiet).toBe(ceremony.quiet.line);
    expect(shelf.captions.stretch_quiet).toBe(milestoneCopy.stretch.quietLine);
    expect(shelf.captions.stretch_quiet).not.toMatch(/\d|[{}]|\bdays?\b/i);
    for (const days of [14, 30, 60, 90, 180, 365]) {
      expect(stretchCaption(days, true)).toBe('A keepsake for the shelf.');
      expect(stretchCaption(days, true)).not.toMatch(/\d/);
      expect(stretchCaption(days, false)).toBe(`${days} days in a row.`);
    }
    expect(stretchCaption(1, false)).toBe('1 day in a row.');
    // The only caption that counts days in a row is the one the quiet line replaces.
    const counting = copyTexts(shelf.captions).filter(({ text }) => /in a row/i.test(text)).map(({ path }) => path);
    expect(counting).toEqual(['stretch.one', 'stretch.other']);
  });

  it('10.12: the "Arrived With {n} Days" keepsake is printed without its count for a withdrawal-risk user', () => {
    // What the log stores for the keepsake (KEEPSAKE_TITLES), for one day and for many.
    for (const days of [1, 2, 6, 45, 3650]) {
      const stored = { kind: 'arrived_with', title: KEEPSAKE_TITLES.arrived_with(days) } as const;
      expect(stored.title).toMatch(/\d/);
      // While the flag holds: one fixed title, with no number and nothing to fill.
      expect(keepsakeTitle(stored, true)).toBe(shelf.titles.arrived_with_quiet);
      expect(keepsakeTitle(stored, true)).toBe('Before We Met');
      // Otherwise the stored title, count and all (4.6, 5.6).
      expect(keepsakeTitle(stored, false)).toBe(stored.title);
    }
    const quiet = shelf.titles.arrived_with_quiet;
    // No count, no word for a number or a length of time, no praise, no mention of drinking or stopping.
    expect(quiet).not.toMatch(/\d|[{}]/);
    expect(quiet).not.toMatch(/\b(?:days?|weeks?|months?|one|two|three|seven|first|count|alcohol|sober|dry|stop\w*|quit\w*|proud|well done|earned)\b/i);
    // It is a title of its own: no other keepsake on the shelf has it.
    const otherTitles: string[] = [
      ...STRETCH_KEEPSAKES.map((entry) => entry.title),
      ...TRAIL_KEEPSAKES.map((entry) => entry.title),
      KEEPSAKE_TITLES.day_we_met, KEEPSAKE_TITLES.full_turn, KEEPSAKE_TITLES.brave_telling, KEEPSAKE_TITLES.way_back, KEEPSAKE_TITLES.wave_jar,
      KEEPSAKE_TITLES.postcard, KEEPSAKE_TITLES.trail_friend,
    ];
    expect(otherTitles).not.toContain(quiet);
    expect(keys(shelf.titles)).toEqual(['arrived_with_quiet']);
  });

  it('keepsakeTitle returns the stored title of every other keepsake, whatever the flag says', () => {
    const kinds: KeepsakeKind[] = [
      'day_we_met', 'arrived_with', 'stretch', 'trail', 'full_turn', 'brave_telling', 'way_back', 'wave_jar', 'postcard', 'found_object', 'user_win', 'trail_friend',
    ];
    for (const kind of kinds) {
      const keepsake: Pick<Keepsake, 'kind' | 'title'> = { kind, title: kind === 'user_win' ? KEEPSAKE_TITLES.user_win : `Title of ${kind}` };
      expect(keepsakeTitle(keepsake, false)).toBe(keepsake.title);
      expect(keepsakeTitle(keepsake, true)).toBe(kind === 'arrived_with' ? 'Before We Met' : keepsake.title);
    }
    // A stretch keepsake keeps its name (R-KEEP-2 settles which ones a flagged user can hold); its count is in the caption.
    for (const { title } of STRETCH_KEEPSAKES) expect(keepsakeTitle({ kind: 'stretch', title }, true)).toBe(title);
  });

  it('10.12, R-KEEP-2: its default caption is the neutral line for a withdrawal-risk user, not "They count."', () => {
    expect(shelf.captions.arrived_with).toBe('You arrived with these. They count.');
    expect(arrivedWithCaption(false)).toBe('You arrived with these. They count.');
    expect(arrivedWithCaption(true)).toBe(shelf.captions.stretch_quiet);
    expect(arrivedWithCaption(true)).toBe('A keepsake for the shelf.');
    expect(arrivedWithCaption(true)).not.toMatch(/count|arrived|\d|[{}]/i);
    // With both helpers nothing printed for the keepsake carries a number or a slot while the flag holds.
    const printed = `${keepsakeTitle({ kind: 'arrived_with', title: KEEPSAKE_TITLES.arrived_with(12) }, true)} ${arrivedWithCaption(true)}`;
    expect(printed).toBe('Before We Met A keepsake for the shelf.');
    expect(fillSlots(shelf.item.a11y, { title: keepsakeTitle({ kind: 'arrived_with', title: KEEPSAKE_TITLES.arrived_with(12) }, true), date: '3 June' })).toBe(
      'Before We Met, 3 June'
    );
  });

  it('a keepsake title reaches the screen through three strings, each filled with what keepsakeTitle returns', () => {
    // A string that prints a keepsake title has the `{title}` slot. A new one must be filled the same way, so
    // the list is pinned here and named in the header of copy/index.ts.
    const withTitle = allCopyFiles().flatMap(({ file, content }) =>
      copyTexts(content)
        .filter(({ text }) => text.includes('{title}'))
        .map(({ path }) => `${file}#${path}`)
    );
    expect(withTitle.sort()).toEqual(['content/copy/ceremony.json#keepsakeA11y', 'content/copy/onboarding.json#meet.keepsake', 'content/copy/shelf.json#item.a11y']);
    const arrived = { kind: 'arrived_with', title: KEEPSAKE_TITLES.arrived_with(9) } as const;
    for (const text of [ceremony.keepsakeA11y, onboarding.meet.keepsake, shelf.item.a11y]) {
      expect(fillSlots(text, { title: keepsakeTitle(arrived, true), date: '3 June' })).not.toMatch(/\d+ Days?\b|\b9\b|\{title\}/);
      expect(fillSlots(text, { title: keepsakeTitle(arrived, false), date: '3 June' })).toContain('Arrived With 9 Days');
    }
  });

  it('4.11: the Trail friends card', () => {
    expect(shelf.captions.trail_friend).toBe('{old name} is tending the far end of the trail');
    expect(settings.companion.change.done).toBe(shelf.captions.trail_friend);
  });

  it('4.6: a second earning is engraved "second time"', () => {
    expect(shelf.tally['2']).toBe('second time');
    expect(shelf.hide.action).toBe('Hide this keepsake');
  });

  it('11.2: the anniversary line', () => {
    expect(shelf.anniversary).toBe("A year ago today: '{user words}'.");
    expect(home.pet.anniversary).toBe(shelf.anniversary);
  });

  it('R-PAUSE-4 and 3.5: the welcome-back question and its three answers', () => {
    expect(returning.welcomeBack.question).toBe('Still going since {date}?');
    expect(returning.welcomeBack.answers).toEqual({
      yes: 'Yes, all alcohol-free',
      'not-quite': 'Not quite — let me update',
      'start-fresh': 'Start fresh from today',
    });
    expect(returning.welcomeBack.goalFits.question).toBe('Does your goal still fit?');
    expect(returning.catchUp.allAf).toBe('All alcohol-free');
    expect(home.cards.pending_confirmation.question).toBe(returning.welcomeBack.question);
  });

  it('3.6: break complete', () => {
    expect(returning.breakComplete.line).toBe('Plan something kind for tomorrow');
    expect(returning.breakComplete.whatNext).toBe('What next?');
    // A break with a drinking day in it is never presented as failed, and reaching the end date is not praised.
    expect(words(returning.breakComplete).toLowerCase()).not.toMatch(/fail|congrat|well done|proud/);
    expect(BREAK_LENGTHS).toEqual([7, 14, 30, 90]);
  });
});

describe('6.3 Talk and 6.4 memory (talk.json, memory.json)', () => {
  it('the chips and tags', () => {
    expect(talk.chips.remember).toBe('Remember this?');
    expect(talk.chips.rememberYes).toBe('Remember this');
    expect(talk.chips.helpIsHere).toBe('Help is here');
    expect(talk.chips.helpOneTap).toBe('Help is one tap away');
    expect(talk.chips.offlineVoice).toBe('offline voice');
    expect(talk.chips.thinking).toBe('thinking it over…');
    expect(talk.chips.notSaved).toBe('Not saved · Keep this message?');
  });

  it('a chip label for every offer the companion can make', () => {
    const intents: Exclude<UiIntent, 'none'>[] = ['offer_breathing', 'offer_sos', 'offer_reasons', 'offer_reach_out', 'offer_plan', 'offer_checkin', 'offer_safety_plan'];
    expect(keys(talk.offers)).toEqual(sorted(intents));
  });

  it('R-USE-3: during a crisis the break card is one inline sentence that says it is an AI', () => {
    expect(talk.crisis.breakInline).toBe("A quick reminder: I'm an AI, not a person, and I'm still here.");
    expect(talk.crisis.breakInline).toContain("I'm an AI, not a person");
    // A single sentence: one terminator, at the very end, and it is not a question.
    expect(talk.crisis.breakInline.match(/[.?!…]/g)).toEqual(['.']);
    expect(talk.crisis.breakInline.endsWith('.')).toBe(true);
  });

  it('10.9: the phrases the consent screen sets in bold are in the consent copy', () => {
    const consent = [disclosuresCopy.aiConsent.sentToAnthropic, disclosuresCopy.aiConsent.sentToServerOnly, disclosuresCopy.aiConsent.neverSent].join(' ');
    expect(talk.aiConsent.emphasis).toHaveLength(4);
    for (const phrase of talk.aiConsent.emphasis) expect(consent).toContain(phrase);
  });

  it('13.5: the AI allowance promise, as the consent footnote and in About', () => {
    const promise =
      'AI replies: wherever they are offered, a free daily allowance of at least 10 replies will always exist, and we will never make the free allowance smaller in order to sell a bigger one.';
    expect(talk.aiConsent.footnote).toBe(promise);
    expect(settings.about.promise.ai).toBe(promise);
    expect(settings.ai.allowance).toBe(promise);
  });

  it('9.5: the seven fact categories and the "Remember this" control', () => {
    const categories: FactCategory[] = ['trigger', 'what_helps', 'win', 'goal', 'preference', 'person_role', 'open_thread'];
    expect(keys(memory.facts.categories)).toEqual(sorted(categories));
    expect(memory.pending.keep).toBe('Remember this');
    expect(keys(memory.facts.source)).toEqual(['ai_suggested_user_confirmed', 'user']);
  });
});

describe('6.3 You and 6.4 settings (settings.json)', () => {
  it('the eleven rows of the You tab, in the contract\'s ids', () => {
    expect(keys(settings.you.rows)).toEqual(sorted(YOU_ROWS.map((row) => row.id)));
    expect(settings.you.rows).toMatchObject({ goal: 'Goal and plan', privacy: 'Privacy and data', ai: 'AI replies', lock: 'Discretion and lock', about: 'Help and About' });
  });

  it('/settings/goal: switching shows "Nothing you\'ve earned changes"', () => {
    expect(settings.goal.nothingChanges).toBe("Nothing you've earned changes");
    expect(keys(settings.goal.modes)).toEqual(sorted(GOAL_MODE_ORDER));
    expect(settings.goal.modes).toEqual(onboarding.goal.modes);
  });

  it('R-PAUSE-1: the four pause options', () => {
    expect(settings.privacy.pause.options).toEqual({ '7': '7 days', '30': '30 days', '90': '90 days', 'until-i-return': 'Until I return' });
    expect(PAUSE_OPTIONS_DAYS).toEqual([7, 30, 90, null]);
    expect(settings.privacy.pause.resume).toBe('Resume');
  });

  it('R-PAUSE-2: pausing presumes nothing, and the copy says what still works', () => {
    expect(settings.privacy.pause.stillWorks).toMatch(/Help.*export and erase/);
    expect(settings.notifications.whilePaused).toContain('no notes arrive');
  });

  it('R-NOT-4: a timed pause offers "Nudge me on that day?"', () => {
    expect(settings.privacy.pause.nudge.question).toBe('Nudge me on that day?');
  });

  it('R-ERASE-1: a plain summary of what goes, "Export first", and no confirm-shaming', () => {
    const { erase } = settings.privacy;
    expect(erase.action).toBe('Erase everything');
    expect(erase.exportFirst).toBe('Export first');
    expect(erase.summary.length).toBeGreaterThanOrEqual(3);
    expect(words(erase).toLowerCase()).not.toMatch(/are you sure|really|give up|abandon|lose your companion|sad to see/);
  });

  it('13.3: what every install sends even without AI', () => {
    expect(settings.privacy.whatLeaves.fetch).toBe('The app fetches updated settings and helpline numbers from our server; that request carries nothing about you.');
    expect(settings.privacy.whatLeaves.count).toBe('We count how often help cards are shown, with nothing that identifies you.');
  });

  it('R-AGE-4: the words for an install where AI is permanently off, and a reason for every other case', () => {
    const reasons: AiUnavailableReason[] = [
      'no_backend', 'permanently_off', 'minor_signal', 'config_stale', 'switched_off', 'retention_unset', 'region_not_cleared', 'update_needed', 'paused', 'no_consent',
    ];
    expect(keys(settings.ai.unavailable)).toEqual(sorted(reasons));
    expect(settings.ai.unavailable.permanently_off).toBe('AI replies are turned off for this install');
  });

  it('R-LOCK-1: the forgotten-PIN text and its two buttons; no hint and no reset question', () => {
    expect(settings.lockScreen.forgot).toEqual({
      link: 'Forgot PIN?',
      body: "We can't recover a PIN, and we can't read your data without it. You can erase this phone's data and start again — and restore from a backup file if you saved one.",
      erase: 'Erase and start again',
      cancel: 'Cancel',
    });
    expect(words(settings.lockScreen).toLowerCase()).not.toMatch(/hint|security question/);
  });

  it('/lock: the PIN dots and the wait read right for none, one and several', () => {
    const dots = (n: number): string => fillSlots(countForm(n, settings.lockScreen.dotsA11y), { n });
    expect([dots(0), dots(1), dots(4)]).toEqual(['No digits entered', '1 digit entered', '4 digits entered']);
    const wait = (seconds: number): string => fillSlots(countForm(seconds, settings.lockScreen.wait), { seconds });
    expect(wait(30)).toBe('Too many tries. You can try again in 30 seconds.');
    expect(wait(1)).toBe('Too many tries. You can try again in 1 second.');
  });

  it('12.5: the recovery screen', () => {
    expect(settings.recovery.line).toBe("We can't unlock your data on this phone. Nothing has been deleted.");
    expect(settings.recovery.tryAgain).toBe('Try again');
    expect(settings.recovery.restore).toBe('Restore from a backup file');
    expect(settings.recovery.startFresh).toBe('Start fresh and keep the old data aside');
  });

  it('12.5, 7.2: the readable-copy warning, and the safety-plan tick box', () => {
    expect(settings.backup.readable.warning).toBe(
      "This file isn't protected. Anyone who has it can read it — think about where you save it. It leaves out any record of help cards."
    );
    expect(settings.backup.readable.leavesOut).toBe('The readable copy leaves out any record of help cards.');
    expect(settings.backup.readable.includeSafetyPlan).toBe('Include my safety plan');
  });

  it('a message for every export and report outcome, and none that says "failed"', () => {
    const exportReasons: Exclude<ExportOutcome, { ok: true }>['reason'][] = ['cancelled', 'passphrase_too_short', 'not_ready', 'failed'];
    expect(keys(settings.backup.outcomes)).toEqual(sorted(['ok', ...exportReasons]));
    const reportReasons: Exclude<ReportOutcome, { ok: true }>['reason'][] = ['no_backend', 'not_signed_in', 'offline', 'rate_limited', 'rejected'];
    expect(keys(settings.about.report.outcomes)).toEqual(sorted(['ok', ...reportReasons]));
    expect(keys(settings.privacy.diagnostics.outcomes)).toEqual(sorted(['ok', ...reportReasons]));
    expect(words(settings).toLowerCase()).not.toMatch(/\bfailed\b|\bfailure\b/);
  });

  it('13.5: the free-forever promise in About', () => {
    expect(`${settings.about.promise.tools} ${settings.about.promise.noPaywall}`).toBe(
      'The tracker and counters, your companion and all its growth, craving tools, the lapse flow, safety and crisis content, the weekly reflection, and export of your data are free, permanently. Nothing that is free today will move behind a paywall.'
    );
  });

  it('the contact address is a slot, never written into copy, and its About row is left out while none is published', () => {
    expect(words(settings)).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}|https?:\/\//i);
    expect(settings.about.links.contact).toContain('{contact}');
    expect(settings.about.links.contact).toBe('Contact for reports: {contact}');
    expect(aboutContactRow(null)).toBeNull();
  });

  it('a report or diagnostics outcome that points to the address has wording for a build with none', () => {
    const needAddress = ['no_backend', 'not_signed_in', 'rejected'];
    expect(keys(settings.about.report.outcomesNoContact)).toEqual(needAddress);
    expect(keys(settings.privacy.diagnostics.outcomesNoContact)).toEqual(needAddress);
    expect(settings.about.report.outcomesNoContact).toEqual({
      no_backend: "This version of the app can't send reports.",
      not_signed_in: "Reports can't be sent from this phone.",
      rejected: "That didn't go through.",
    });
    expect(settings.privacy.diagnostics.outcomesNoContact).toEqual({
      no_backend: "This version of the app can't send them.",
      not_signed_in: "These can't be sent from this phone.",
      rejected: "That didn't go through.",
    });
  });
});

describe('the words for units and the shell', () => {
  it('each file that shows an amount has both unit words in one and many', () => {
    for (const group of [onboarding.units, home.units, checkin.units, lapse.units, journey.units, settings.units]) {
      expect(keys(group)).toEqual(UNIT_LABELS);
      expect(group).toEqual({ 'standard drink': { one: 'standard drink', other: 'standard drinks' }, unit: { one: 'unit', other: 'units' } });
    }
  });

  it('6.1: the tab bar reads Home, Journey, "I need a moment", Talk, You', () => {
    expect(shell.tabs).toEqual({ home: 'Home', journey: 'Journey', sos: 'I need a moment', talk: 'Talk', you: 'You' });
  });
});

describe('[DRAFT-CLIN] wording is used whole or not at all (COPY_FILES)', () => {
  // The general files are unsigned (gate G1 covers the safety set only), so a clinical sentence may sit in
  // them only word for word, never shortened or reworded. Sources this module can read: the twelve skill-card
  // bodies and the two honest notes. The "Why we ask" text of 10.2 is domain-safety's file; the spec's words
  // are repeated here because the pattern screen of onboarding.json sits beside them.
  const WHY_WE_ASK =
    "Stopping suddenly can be risky for some people. These questions help us show you the right information. They aren't a test and there are no wrong answers. Your answers stay on this phone.";
  const sources: { from: string; text: string }[] = [
    ...SKILL_CARD_LIST.flatMap((card) => card.body.map((text) => ({ from: `skill card: ${card.slug}`, text }))),
    { from: 'honest note: first weeks', text: milestoneCopy.honestNotes.firstWeeks.text },
    { from: 'honest note: urges', text: milestoneCopy.honestNotes.urges.text },
    { from: '10.2 Why we ask', text: WHY_WE_ASK },
  ];
  const sentencesOf = (text: string): string[] => text.split(/(?<=[.?!])\s+/).filter((sentence) => sentence.trim() !== '');
  const SENTENCES = sources.flatMap(({ from, text }) => sentencesOf(text).map((sentence) => ({ from, sentence, bare: bareWords(sentence) })));
  /** A shared run of this many words is a borrowed sentence, not two texts that happen to use the same phrase. */
  const RUN = 5;
  /** Strings that share such a run for a stated reason. An entry that no longer shares one fails the test. */
  const ECHOES: Readonly<Record<string, string>> = {
    'content/copy/lapse.json#debrief.offer': 'echoes the question of its own screen, "What was going on?" (5.3 step 4), which skill card 10 also uses',
  };
  const runs = (bare: readonly string[], length: number): string[] =>
    bare.length < length ? [] : bare.slice(0, bare.length - length + 1).map((_word, start) => bare.slice(start, start + length).join(' '));
  /** The clinical sentences a text borrows from without quoting them whole. */
  const borrowed = (text: string): { from: string; sentence: string }[] => {
    const bare = bareWords(text);
    const own = new Set(runs(bare, RUN));
    const joined = ` ${bare.join(' ')} `;
    return SENTENCES.filter(({ bare: source }) => runs(source, RUN).some((run) => own.has(run)) && !joined.includes(` ${source.join(' ')} `)).map(
      ({ from, sentence }) => ({ from, sentence })
    );
  };

  it('no string of the general copy shortens or rewords a clinical sentence', () => {
    expect(SENTENCES.length).toBeGreaterThan(40);
    const sharing = GENERAL_TEXTS.map(({ where, text }) => ({ where, text, borrowed: borrowed(text) })).filter((entry) => entry.borrowed.length > 0);
    expect(sharing.filter(({ where }) => !(where in ECHOES))).toEqual([]);
    expect(sharing.map(({ where }) => where).filter((where) => where in ECHOES).sort()).toEqual(Object.keys(ECHOES).sort());
  });

  it('the check is live: it catches a shortened sentence and passes a whole one', () => {
    expect(borrowed('A plan made in a calm moment is easier to follow in a hard one.').map(({ from }) => from)).toEqual(['skill card: if-then-plans']);
    expect(borrowed('They help us show you the right information. There are no wrong answers.').map(({ from }) => from)).toEqual(['10.2 Why we ask', '10.2 Why we ask']);
    expect(borrowed('There are no wrong answers.').map(({ from }) => from)).toEqual(['10.2 Why we ask']);
    expect(borrowed('A plan made in a calm moment is easier to follow than a decision made in a hard one.')).toEqual([]);
    expect(borrowed(sos.entry.firstUse)).toEqual([]);
  });

  it('the two labels that used to borrow one are plain labels now', () => {
    expect(kit.plans.intro).toBe('Your if-then plans.');
    expect(onboarding.pattern.intro).toBe('One question at a time.');
  });
});
