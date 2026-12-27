/** Public surface of src/ai. See README.md. */
export { mendHeard } from './heard';
export {
  LESSONS_KEY, LESSON_LIMITS, PLAYBOOK_MAX, SEAT_MODEL, askLessons, cleanLesson, cleanPlaybook, factsText, learnedView, lessonsFrom, lessonsOf, lessonsRequest, mergeLessons, readLessons, sameness, sideOf, struckFrom,
  withLessons, writeLessons, type CrewLessons, type Lesson, type LessonFacts, type MemberLessons, type Written,
} from './lessons';
export { Council, type CouncilAsk, type CouncilMoment, type CouncilOptions, type CouncilTurn } from './council';
export { createAiClient, extractJson, type AiClientOptions, type ThinkingChatRequest } from './client';
export { LlmDirector, TAUNT_MAX_WORDS, adapts, buildDirectorPrompt, type DirectorTrace, type LlmDirectorOptions } from './chorus';
export {
  Advisor, COUNTERS, recommend, type AdvisorLineMeta, type AdvisorOptions, type AdvisorSituation,
} from './advisor';
export { digestText, gateName, locate, placeName, resolveNear, type DigestTower, type GameDigest } from './digest';
export { checkCommands, describeCommand, describeCommands, isOrder, isQuestion, namesSeveral, parseOrder, quickOrder, type CheckedCommands } from './orders';
export {
  MAX_MEMORIES, NEMESIS_KEY, NemesisMemory, heuristicMemory, many, mergeMemories, readHabits, type BattleSummary, type NemesisEntry, type RecallContext,
} from './nemesis';
export {
  VOICE_PRIORITY, VoiceDirector, subtitleMs, type SpeakOptions, type SpeakOutcome, type Subtitle, type VoiceDirectorOptions,
} from './voice';
export { templateExpansion, writeExpansion, type ExpansionMission, type ExpansionOptions, type ExpansionOutline, type GroundPlan, type MissionFacts } from './atlas';
export { CUE_GUIDE, PERSONAS, SPEECH_RULES, WORLD_PRIMER, calledAs, persona, personaPrompt, sidesWithWarden, speechRules, type Persona } from './personas';
