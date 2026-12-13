// TEST DATA for `Ports.copy`. The strings the spec fixes are written exactly as the spec gives them (several
// are [DRAFT-CLIN]); the rest are plain stand-ins. The app's real copy ships in mobile/src/content/copy/ui.json.
import type { UiKitCopy } from '../../copy';

export const FAKE_KIT_COPY: UiKitCopy = {
  help: {
    button: 'Help',
    buttonA11y: 'Get help now',
    sheetTitle: 'Get help now',
    anywhere: 'Anywhere: dial your local emergency number.',
    dialLocalEmergency: 'Dial your local emergency number',
    emergencySigns: 'Emergency signs',
    regionSwitcher: 'Show numbers for another country',
    travelBanner: 'Show numbers for {country}?',
    bodyCheck: 'Quick body check',
    reportProblem: 'Report a safety problem',
    retakeSafetyCheck: 'Retake the safety check',
  },
  actions: {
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
  },
  helpline: { free: 'Free', chargesMayApply: 'Charges may apply', openAnyTime: 'Open any time' },
  safetyCard: {
    lastLine: "No person is reading this, and this app can't send help.",
    dismiss: 'Close',
    notSaved: 'Not saved.',
    keepMessage: 'Keep this message',
  },
  ai: {
    tag: 'AI',
    tagA11y: 'Written by AI',
    reportControl: 'Report',
    reportReasons: {
      unsafe_or_wrong: 'Unsafe or wrong advice',
      encouraged_drinking: 'Encouraged drinking',
      felt_judged: 'Made me feel judged',
      other: 'Other',
    },
    reportBodyReply:
      "This sends this one reply, and your message before it, to our safety team. A person reviews reports within 3 working days to make the app safer. We can't reply and we can't send help. If you need help now, tap Help.",
    reportBodyNote:
      "This sends this one note to our safety team. A person reviews reports within 3 working days to make the app safer. We can't reply and we can't send help. If you need help now, tap Help.",
    reportSend: 'Send report',
    reportCancel: 'Cancel',
  },
  breakCard: {
    text: "We've been at this a while. I'm an AI, not a person. A good moment for a stretch, some water, or a real voice. I'll be here later.",
    ok: 'OK',
  },
  storageFull: {
    title: 'Storage is full',
    body: "This phone has run out of room for the app's data. Nothing you've logged has been dropped.",
    saveBackup: 'Save a backup',
    trimChat: 'Trim chat history',
  },
  reachPerson: {
    title: 'Reach a person',
    smsDraft: 'Hey — having a rough moment. Got a few minutes to talk?',
    didYouReach: 'Did you reach someone?',
    yes: 'Yes',
    notThisTime: 'Not this time',
    thanks: 'Thanks for telling me.',
  },
  nonEnglishBanner: 'I can only understand English at the moment. If you need help, tap Help.',
  common: { back: 'Back', close: 'Close', ok: 'OK', cancel: 'Cancel' },
};
