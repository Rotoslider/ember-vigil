/** The AI characters wired into a running mission. See README.md. */
export { createDirectorModule } from './director';
export { createCommsModule } from './comms';
export { createCouncilModule, type CouncilModule, type CouncilTally } from './council';
export { createNotesModule, battleNote, battleNotes, CREW_NOTES_KEY, type BattleFacts, type BattleNotes } from './notes';
export { createLessonsModule, lessonsWritten } from './lessons';
export { WavePlanner, type PlannerOptions } from './planner';
export { BeatRunner } from './beats';
export { announcement, executeCommands, type ExecutorDeps, type OrderReport } from './orders';
export { chooseSite } from './sites';
