// The copy files and the contract (contracts/copy.ts): every file COPY_FILES assigns to companion-content
// exists, has the shape the contract names, and holds nothing but strings.
import fs from 'node:fs';
import path from 'node:path';

import { APP_NAME } from '@/contracts/constants';
import { COPY_FILES } from '@/contracts/copy';
import { FAKE_KIT_COPY } from '@/contracts/ports/fakes/copy';
import { RETENTION_MODES } from '@/contracts/generated/protocol/config';

import { FEATURE_COPY, allCopyFiles, copyTexts, disclosuresCopy, uiCopy } from '..';

const SRC = path.resolve(__dirname, '../../..');
const COPY_DIR = path.resolve(__dirname, '..');

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

function readJson(file: string): Json {
  return JSON.parse(fs.readFileSync(path.join(SRC, file), 'utf8')) as Json;
}

/** The dotted key paths of every leaf, sorted: two objects with the same list have the same shape. */
function keyPaths(node: Json, prefix = ''): string[] {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return [prefix];
  return Object.keys(node)
    .flatMap((key) => keyPaths(node[key], prefix === '' ? key : `${prefix}.${key}`))
    .sort();
}

/** Problems that make a file something other than a `CopyFile`: a non-string leaf, an empty or untrimmed string, an empty group. */
function shapeProblems(node: Json, where: string): string[] {
  if (typeof node === 'string') {
    if (node.trim() === '') return [`${where}: empty string`];
    if (node !== node.trim()) return [`${where}: untrimmed string`];
    return /\s{2,}|\n|\t/.test(node) ? [`${where}: doubled space, tab or line break`] : [];
  }
  if (Array.isArray(node)) {
    if (node.length === 0) return [`${where}: empty list`];
    return node.flatMap((item, index) => (typeof item === 'string' ? shapeProblems(item, `${where}[${index}]`) : [`${where}[${index}]: a list may hold strings only`]));
  }
  if (node !== null && typeof node === 'object') {
    const keys = Object.keys(node);
    if (keys.length === 0) return [`${where}: empty group`];
    return keys.flatMap((key) => shapeProblems(node[key], `${where}.${key}`));
  }
  return [`${where}: ${JSON.stringify(node)} is not a string, a list of strings or a group`];
}

const OWNED = COPY_FILES.filter((spec) => spec.owner === 'companion-content');

describe('copy files: the contract (COPY_FILES)', () => {
  it('every file COPY_FILES assigns to companion-content exists and parses', () => {
    expect(OWNED.length).toBe(18);
    for (const spec of OWNED) expect({ file: spec.file, exists: fs.existsSync(path.join(SRC, spec.file)) }).toEqual({ file: spec.file, exists: true });
    for (const spec of OWNED) expect(() => readJson(spec.file)).not.toThrow();
  });

  it('the directory holds those files and shell.json, and nothing else', () => {
    const onDisk = fs.readdirSync(COPY_DIR).filter((name) => name.endsWith('.json')).sort();
    const expected = [...OWNED.map((spec) => path.basename(spec.file)), 'shell.json'].sort();
    expect(onDisk).toEqual(expected);
  });

  it('the typed index names every general file once, and ui.json and disclosures.json apart', () => {
    const indexed = allCopyFiles().map((entry) => entry.file).sort();
    expect(indexed).toEqual([...OWNED.map((spec) => spec.file), 'content/copy/shell.json'].sort());
    expect(allCopyFiles().filter((entry) => entry.set === 'safety').map((entry) => entry.file)).toEqual(['content/copy/disclosures.json']);
    expect(Object.keys(FEATURE_COPY)).not.toContain('ui');
    expect(Object.keys(FEATURE_COPY)).not.toContain('disclosures');
  });

  it.each(allCopyFiles().map((entry) => entry.file))('%s is a CopyFile: strings, lists of strings and groups only', (file) => {
    expect(shapeProblems(readJson(file), path.basename(file))).toEqual([]);
  });

  it('copyTexts reads every string of a file, in file order', () => {
    expect(copyTexts({ a: 'one', b: { c: ['two', 'three'], d: 'four' } })).toEqual([
      { path: 'a', text: 'one' },
      { path: 'b.c[0]', text: 'two' },
      { path: 'b.c[1]', text: 'three' },
      { path: 'b.d', text: 'four' },
    ]);
    for (const { content } of allCopyFiles()) expect(copyTexts(content).length).toBeGreaterThan(0);
  });

  it('the app name is never written into copy: it is the {app} slot (1.1)', () => {
    for (const { file, content } of allCopyFiles()) {
      const named = copyTexts(content).filter(({ text }) => text.includes(APP_NAME));
      expect({ file, named }).toEqual({ file, named: [] });
    }
  });
});

describe('ui.json: UiKitCopy', () => {
  it('has exactly the keys of UiKitCopy', () => {
    // FAKE_KIT_COPY is typed `UiKitCopy` with no optional key, so its key paths are the interface's.
    expect(keyPaths(readJson('content/copy/ui.json'))).toEqual(keyPaths(FAKE_KIT_COPY as unknown as Json));
    expect(uiCopy.help.button).toBe('Help');
  });

  it('6.1, 10.6, 10.8, 10.9, 10.11, 11.3: the strings the spec fixes are exact', () => {
    expect(uiCopy.help.button).toBe('Help');
    expect(uiCopy.help.buttonA11y).toBe('Get help now');
    expect(uiCopy.help.anywhere).toBe('Anywhere: dial your local emergency number.');
    expect(uiCopy.help.dialLocalEmergency).toBe('Dial your local emergency number');
    expect(uiCopy.help.travelBanner).toBe('Show numbers for {country}?');
    expect(uiCopy.help.reportProblem).toBe('Report a safety problem');
    expect(uiCopy.actions).toEqual({
      call: 'Call {target}',
      text: 'Text {target}',
      open_safety_plan: 'Open my safety plan',
      im_okay: "I'm okay — this isn't about me right now",
      show_someone: 'Show this to someone with you',
      leave_screen: 'Leave this screen',
      check_in_later: 'Check in with me later',
      done: 'Done',
      continue: 'Continue',
      emergency_signs: 'Emergency signs',
      doctor_script: 'What to say to a doctor',
      retake_safety_check: 'Retake the safety check',
      understand: 'I understand',
      add_person: 'Add a person',
      find_helpline: 'Find a helpline',
      find_service: 'Find a service',
    });
    expect(uiCopy.helpline).toEqual({ free: 'Free', chargesMayApply: 'Charges may apply', openAnyTime: 'Open any time' });
    expect(uiCopy.safetyCard.lastLine).toBe("No person is reading this, and this app can't send help.");
    expect(uiCopy.safetyCard.notSaved).toBe('Not saved.');
    expect(uiCopy.safetyCard.keepMessage).toBe('Keep this message');
    expect(uiCopy.ai.tag).toBe('AI');
    expect(uiCopy.ai.tagA11y).toBe('Written by AI');
    expect(uiCopy.ai.reportReasons).toEqual({
      unsafe_or_wrong: 'Unsafe or wrong advice',
      encouraged_drinking: 'Encouraged drinking',
      felt_judged: 'Made me feel judged',
      other: 'Other',
    });
    expect(uiCopy.ai.reportBodyReply).toBe(
      "This sends this one reply, and your message before it, to our safety team. A person reviews reports within 3 working days to make the app safer. We can't reply and we can't send help. If you need help now, tap Help."
    );
    expect(uiCopy.ai.reportBodyNote).toBe(
      "This sends this one note to our safety team. A person reviews reports within 3 working days to make the app safer. We can't reply and we can't send help. If you need help now, tap Help."
    );
    expect(uiCopy.ai.reportSend).toBe('Send report');
    expect(uiCopy.ai.reportCancel).toBe('Cancel');
    expect(uiCopy.reachPerson.smsDraft).toBe('Hey — having a rough moment. Got a few minutes to talk?');
    expect(uiCopy.reachPerson.didYouReach).toBe('Did you reach someone?');
    expect(uiCopy.reachPerson.yes).toBe('Yes');
    expect(uiCopy.reachPerson.notThisTime).toBe('Not this time');
    expect(uiCopy.nonEnglishBanner).toBe('I can only understand English at the moment. If you need help, tap Help.');
  });

  it('R-LOG-6: the "Storage is full" sheet has its two buttons', () => {
    expect(uiCopy.storageFull.title).toBe('Storage is full');
    expect(uiCopy.storageFull.saveBackup).toBe('Save a backup');
    expect(uiCopy.storageFull.trimChat).toBe('Trim chat history');
    // Journey events are never dropped, and the sheet says so.
    expect(uiCopy.storageFull.body).toContain("Nothing you've logged has been dropped.");
  });

  it('R-USE-3: the break card is the exact copy of 10.9, with one button', () => {
    expect(uiCopy.breakCard).toEqual({
      text: "We've been at this a while. I'm an AI, not a person. A good moment for a stretch, some water, or a real voice. I'll be here later.",
      ok: 'OK',
    });
  });
});

describe('disclosures.json: DisclosuresCopy (10.9, exact copy)', () => {
  const EXPECTED_KEYS = [
    'about.aiCompanion', 'about.coercionNote', 'about.notMedicalDevice', 'about.staysOnPhone',
    'aiConsent.accept', 'aiConsent.canBeWrong', 'aiConsent.decline', 'aiConsent.intro', 'aiConsent.neverSent', 'aiConsent.passThrough',
    ...RETENTION_MODES.map((mode) => `aiConsent.retention.${mode}`),
    'aiConsent.sentToAnthropic', 'aiConsent.sentToServerOnly', 'aiConsent.title', 'aiConsent.turnOff',
    'aiTag.a11y', 'aiTag.tag', 'breakCard.ok', 'breakCard.text',
    ...RETENTION_MODES.map((mode) => `eraseRetention.${mode}`),
    'identityAnswer', 'safetyCardLastLine', 'sessionLine', 'talkLabel.ai', 'talkLabel.scripted',
  ].sort();

  it('has exactly the keys of DisclosuresCopy', () => {
    expect(keyPaths(readJson('content/copy/disclosures.json'))).toEqual(EXPECTED_KEYS);
  });

  it('onboarding "What this is": lines 1 to 3 and the coercion note', () => {
    expect(disclosuresCopy.about).toEqual({
      aiCompanion: 'Your companion is an AI — a made-up creature, not a person, and not a doctor, therapist or counsellor.',
      notMedicalDevice:
        'This app is not a medical device and not a substitute for professional care. Please talk to a healthcare professional about your health. Anything an AI says can be wrong — check what matters.',
      staysOnPhone:
        "What you write and log stays on this phone unless you turn on AI replies, and we'll ask first. We count how often help cards are shown, with nothing that identifies you.",
      coercionNote:
        "Good to know: anyone who can unlock your phone and this app can read what's here, and a court could order a phone to be handed over. The numbers here are your own notes. They aren't proof of sobriety, and we never certify them.",
    });
  });

  it('the Talk label, the session line (R-USE-2), the break card (R-USE-3) and the identity answer', () => {
    expect(disclosuresCopy.talkLabel).toEqual({
      ai: 'AI companion · no human reads this · can be wrong · not a clinician',
      scripted: 'Scripted companion · works offline',
    });
    expect(disclosuresCopy.sessionLine).toBe("Quick reminder: I'm an AI companion, not a person or a clinician, and no one else reads this.");
    expect(disclosuresCopy.breakCard).toEqual({
      text: "We've been at this a while. I'm an AI, not a person. A good moment for a stretch, some water, or a real voice. I'll be here later.",
      ok: 'OK',
    });
    expect(disclosuresCopy.identityAnswer).toBe(
      "Stepping out of character for a second: I'm an AI language model voicing a made-up creature. I don't have a body or human feelings, no person is reading this, and I can get things wrong. I can still keep you company. Shall we carry on?"
    );
  });

  it('the AI consent screen', () => {
    const { aiConsent } = disclosuresCopy;
    expect(aiConsent.title).toBe('Want {name} to reply in its own words?');
    expect(aiConsent.intro).toBe('Right now {name} uses lines we wrote, and everything you write and log stays on your phone. If you turn on AI replies:');
    expect(aiConsent.sentToAnthropic).toBe(
      "Sent to our server and on to Anthropic, the company whose AI model (Claude) writes the reply: what you type in Talk; the reasons and notes you've chosen to keep under 'What {name} remembers'; your goal type; today's mood and craving; a few counts (such as days you've checked in); and settings that tell the AI what not to say — for example 'don't talk about cutting down' — which are based on your goal and your safety check."
    );
    expect(aiConsent.sentToServerOnly).toBe(
      'Sent to our server only, not to Anthropic: the country or state you chose (so we can check AI replies are allowed there) and an app token that shows the request comes from a genuine copy of this app.'
    );
    expect(aiConsent.neverSent).toBe(
      "Never sent anywhere: your name or nickname, your companion's name, your contacts, your precise location, your drink log, or your individual safety-check answers. Never sent to Anthropic: anything that identifies your phone or this install."
    );
    expect(aiConsent.passThrough).toBe('Our server passes messages through and does not store them. {retention sentence}. Anthropic does not use them to train its models.');
    expect(aiConsent.canBeWrong).toBe('An AI can be wrong. It is not a clinician, and no person reads your messages.');
    expect(aiConsent.turnOff).toBe('You can turn this off any time in You → AI replies. Everything else works the same without it.');
    expect(aiConsent.accept).toBe('Turn on AI replies');
    expect(aiConsent.decline).toBe('Keep it on my phone');
  });

  it('the retention sentence by mode reads as the spec gives it once it sits in its sentence', () => {
    const { passThrough, retention } = disclosuresCopy.aiConsent;
    const shown = (mode: (typeof RETENTION_MODES)[number]): string => passThrough.replace('{retention sentence}', retention[mode]);
    expect(shown('zdr')).toBe(
      'Our server passes messages through and does not store them. Anthropic does not keep your messages after replying. Anthropic does not use them to train its models.'
    );
    expect(shown('provider_delete')).toBe(
      'Our server passes messages through and does not store them. Anthropic may keep your messages for up to {days} days, and deletes them when you erase your data here. Anthropic does not use them to train its models.'
    );
    expect(shown('scheduled_expiry')).toBe(
      "Our server passes messages through and does not store them. Anthropic may keep your messages for up to {days} days for safety monitoring. They can't be deleted sooner on request, including when you erase your data here. Anthropic does not use them to train its models."
    );
    // No variant ends with its own full stop: the sentence around it supplies one.
    for (const mode of RETENTION_MODES) expect(retention[mode].endsWith('.')).toBe(false);
  });

  it('R-ERASE-1: the truthful processor sentence of the erase summary, by retention mode', () => {
    expect(disclosuresCopy.eraseRetention).toEqual({
      zdr: 'Anthropic keeps nothing, so there is nothing to delete there.',
      provider_delete: 'We also ask Anthropic to delete what it holds.',
      scheduled_expiry: "Messages Anthropic has already processed can't be deleted on request. They expire on its schedule, within {days} days. Nothing more is sent.",
    });
    expect(Object.keys(disclosuresCopy.eraseRetention).sort()).toEqual([...RETENTION_MODES].sort());
  });

  it('ui.json repeats the break card, the "AI" tag and the last line: the two files are equal', () => {
    expect(uiCopy.breakCard).toEqual(disclosuresCopy.breakCard);
    expect({ tag: uiCopy.ai.tag, a11y: uiCopy.ai.tagA11y }).toEqual(disclosuresCopy.aiTag);
    expect(uiCopy.safetyCard.lastLine).toBe(disclosuresCopy.safetyCardLastLine);
  });
});
