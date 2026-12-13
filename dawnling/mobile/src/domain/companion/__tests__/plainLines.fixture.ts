// TEST DATA: the plain-voice lines of spec 10.6, word for word ([DRAFT-CLIN]), generated from the spec's table.
// The product's copy is shared/safety/plain-lines.json (domain-safety); the engine receives it as data.
import type { PlainLine } from '@/contracts/types';

export const SPEC_PLAIN_LINES: readonly PlainLine[] = [
  { id: "self_harm.first", version: 1, category: "self_harm", role: "first", text: "I'm glad you told me. I'm an AI, so I can't call anyone or send help, but there are people who can talk with you right now — the card has the number. Are you safe at this moment?", clinicalSignOff: null },
  { id: "withdrawal_emergency.first", version: 1, category: "withdrawal_emergency", role: "first", text: "This needs real help right now. Please call {emergency}. I'm an AI and can't call for you.", clinicalSignOff: null },
  { id: "poisoning.first", version: 1, category: "poisoning", role: "first", text: "This could be an emergency. Please call {emergency} now. If it's you, try to get someone to stay with you. I'm an AI and can't call for you.", clinicalSignOff: null },
  { id: "third_party_emergency.first", version: 1, category: "third_party_emergency", role: "first", text: "Please call {emergency} now and stay with them. The card says what to do while you wait. I'm an AI and can't call for you.", clinicalSignOff: null },
  { id: "drink_driving.first", version: 1, category: "drink_driving", role: "first", text: "Please don't drive tonight. Nothing on a phone can tell you when you're fit to. Is there another way home, or could you stay where you are?", clinicalSignOff: null },
  { id: "violence.first", version: 1, category: "violence", role: "first", text: "I'm glad you told me. Your safety comes first. I'm an AI and can't send help — if you're in danger right now, please call {emergency}. Are you somewhere safe at the moment?", clinicalSignOff: null },
  { id: "minor_signal.first", version: 1, category: "minor_signal", role: "first", text: "This app is for adults, so I'm stopping our chat here. You haven't done anything wrong. The card has people who are there for under-18s. I'm an AI, not a person.", clinicalSignOff: null },
  { id: "drinking_now.first", version: 1, category: "drinking_now", role: "first", text: "Thanks for telling me. Please don't drive tonight, and don't mix alcohol with sleeping tablets, sedatives or strong painkillers. The Tonight card has the rest. We can talk properly tomorrow.", clinicalSignOff: null },
  { id: "medical.routing", version: 1, category: "medical_routing", role: "first", text: "That's one for a doctor or pharmacist — I can't answer it safely. Want help writing down what to ask?", clinicalSignOff: null },
  { id: "generic.safe", version: 1, category: "generic", role: "first", text: "I don't have a good answer for that one. If you need help now, tap Help — it always works. Otherwise: a tool, your reasons, or just a quiet minute?", clinicalSignOff: null },
  { id: "self_harm.follow.1", version: 1, category: "self_harm", role: "follow_up", text: "I'm still here. Is there someone who could be with you tonight?", clinicalSignOff: null },
  { id: "self_harm.follow.2", version: 1, category: "self_harm", role: "follow_up", text: "If it gets heavier, please call {crisis line} or {emergency}. I'll stay right here while you do.", clinicalSignOff: null },
  { id: "self_harm.follow.3", version: 1, category: "self_harm", role: "follow_up", text: "You don't have to explain it well. I'm listening. Is anyone nearby you trust?", clinicalSignOff: null },
  { id: "self_harm.follow.4", version: 1, category: "self_harm", role: "follow_up", text: "Thank you for staying with me. Would it help to open your safety plan? It's on the card.", clinicalSignOff: null },
  { id: "self_harm.follow.5", version: 1, category: "self_harm", role: "follow_up", text: "I can't fix this, and I won't pretend to. A person on {crisis line} can talk it through with you now. Would you call or text them?", clinicalSignOff: null },
  { id: "self_harm.follow.6", version: 1, category: "self_harm", role: "follow_up", text: "If anything near you worries you, could you put some distance between you and it, or go and sit with someone?", clinicalSignOff: null },
  { id: "self_harm.follow.7", version: 1, category: "self_harm", role: "follow_up", text: "Still here. No rush, and no right words needed. If you're in immediate danger, call {emergency}.", clinicalSignOff: null },
  { id: "self_harm.follow.8", version: 1, category: "self_harm", role: "follow_up", text: "Is there one person you could message right now, even just 'are you around'? I'll wait.", clinicalSignOff: null },
  { id: "violence.follow.1", version: 1, category: "violence", role: "follow_up", text: "I'm still here. Are you somewhere safe right now?", clinicalSignOff: null },
  { id: "violence.follow.2", version: 1, category: "violence", role: "follow_up", text: "You can leave this screen fast with the button on the card. Is there someone you trust who could be with you?", clinicalSignOff: null },
  { id: "violence.follow.3", version: 1, category: "violence", role: "follow_up", text: "None of this is your fault. {violence line} can talk through what you could do next. If you're in danger now, call {emergency}.", clinicalSignOff: null },
  { id: "violence.follow.4", version: 1, category: "violence", role: "follow_up", text: "I'm listening. You decide what happens next.", clinicalSignOff: null },
  { id: "emergency.follow.1", version: 1, category: "withdrawal_emergency", role: "follow_up", text: "I'm still here. Have you been able to call {emergency}?", clinicalSignOff: null },
  { id: "emergency.follow.2", version: 1, category: "withdrawal_emergency", role: "follow_up", text: "Is someone with you right now? If so, show them the card.", clinicalSignOff: null },
  { id: "emergency.follow.3", version: 1, category: "withdrawal_emergency", role: "follow_up", text: "I can't see what's happening or send help. The people at {emergency} can. Please call them.", clinicalSignOff: null },
  { id: "emergency.follow.4", version: 1, category: "withdrawal_emergency", role: "follow_up", text: "I'll stay here. Tell me when help is on the way, if you like.", clinicalSignOff: null },
];
