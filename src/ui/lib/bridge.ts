/**
 * Bridge access for components. The UI talks ONLY to the UiBridge (src/core/ui.ts):
 *   const { state, commands } = useBridge();
 *   state.hud.value.flux   // reading `.value` in render subscribes the component (signals)
 *   commands.callNextWave()
 */
import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { UiBridge, UiCommands, UiState } from '../../core/ui';

export const BridgeContext = createContext<UiBridge | null>(null);

export function useBridge(): UiBridge {
  const b = useContext(BridgeContext);
  if (!b) throw new Error('useBridge(): no <BridgeContext.Provider> above this component (use mountUi or wrap in BridgeContext)');
  return b;
}
export const useUiState = (): UiState => useBridge().state;
export const useCommands = (): UiCommands => useBridge().commands;

/** UI feedback sounds understood by `commands.uiSound`. */
export type UiSoundId = 'hover' | 'click' | 'back' | 'error' | 'confirm';

const NO_SOUND = (_id: UiSoundId): void => {};

/** Returns `play(id)`; a no-op when there is no bridge (components stay usable in isolation). */
export function useUiSound(): (id: UiSoundId) => void {
  const b = useContext(BridgeContext);
  return b ? b.commands.uiSound : NO_SOUND;
}
