/** Screen registry used by the router in App.tsx (`mission` is routed to hud/Hud.tsx). */
import type { ComponentType } from 'preact';
import type { Screen } from '../../core/ui';
import { Boot } from './Boot';
import { Title } from './Title';
import { Campaign } from './Campaign';
import { Briefing } from './Briefing';
import { Skirmish } from './Skirmish';
import { Expansions } from './Expansions';
import { Tech } from './Tech';
import { Codex } from './Codex';
import { Settings } from './Settings';
import { Services } from './services/Services';
import { Loading } from './Loading';
import { Debrief } from './Debrief';
import { Credits } from './Credits';
import './screens.css';

export const SCREENS: Record<Exclude<Screen, 'mission'>, ComponentType> = {
  boot: Boot, title: Title, campaign: Campaign, briefing: Briefing, skirmish: Skirmish, expansions: Expansions,
  tech: Tech, codex: Codex, settings: Settings, services: Services, loading: Loading, debrief: Debrief, credits: Credits,
};
export { Boot, Title, Campaign, Briefing, Skirmish, Expansions, Tech, Codex, Settings, Services, Loading, Debrief, Credits };
