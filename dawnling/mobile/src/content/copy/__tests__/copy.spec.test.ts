// Where the spec quotes copy, the files use it verbatim. One test per rule id or spec passage; each reads the
// key a feature screen reads. ([DRAFT-CLIN] wording of the clinician-first pathway is domain-safety's, in
// content/safety/copy/.)
import {
  BREAK_LENGTHS, GOAL_MODE_ORDER, PAUSE_OPTIONS_DAYS, SOS_TOOLS, SPECIES_ORDER,
} from '@/contracts/constants';
import { HOME_CARD_PRIORITY } from '@/contracts/defaults';
import { HELP_TOPICS, KIT_LEARN_TOPICS, KIT_SECTIONS, YOU_ROWS } from '@/contracts/routes';
import type { AiUnavailableReason, ExportOutcome, ReportOutcome, RestoreOutcome } from '@/contracts/ports/services';
import type { Craving, FactCategory, MoodReport, TriggerTag, UiIntent } from '@/contracts/types';

import { SPECIES_DECKS } from '../../lines';
import { FEATURE_COPY, copyTexts, disclosuresCopy, uiCopy } from '..';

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

  it('R-STR-5: hours since the last drink are "about {h} hours"', () => {
    expect(journey.counters.sinceLastDrink).toContain('about {h} hours');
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
    expect(talk.crisis.breakInline).toContain("I'm an AI, not a person.");
    expect(talk.crisis.breakInline).not.toContain('?');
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

  it('the contact address is a slot, never written into copy', () => {
    expect(words(settings)).not.toMatch(/@[a-z0-9-]+\.[a-z]{2,}|https?:\/\//i);
    expect(settings.about.links.contact).toContain('{contact}');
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
