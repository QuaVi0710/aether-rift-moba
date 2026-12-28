import { useEffect, useRef } from 'react';
import { MobaEngine } from './game/MobaEngine.ts';
import { useGameStore } from './store/useGameStore.ts';
import { useAppStore } from './store/useAppStore.ts';
import { AuthScreen } from './components/AuthScreen.tsx';
import { HubAndLobby } from './components/HubAndLobby.tsx';
import { PcHud } from './components/PcHud.tsx';
import { MobileHud } from './components/MobileHud.tsx';
import { Overlays } from './components/Overlays.tsx';

function InGameView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MobaEngine | null>(null);
  const controlMode = useGameStore((s) => s.controlMode);
  const matchJoin = useAppStore((s) => s.matchJoin);

  useEffect(() => {
    if (!containerRef.current) return;
    const engine = new MobaEngine(containerRef.current, matchJoin);
    engineRef.current = engine;

    const onKeyDown = (e: KeyboardEvent) => {
      const appState = useAppStore.getState();
      if (e.key === 'Enter') {
        if (!appState.chatInputOpen) {
          e.preventDefault();
          appState.setChatInputOpen(true);
        }
        return;
      }
      if (appState.chatInputOpen) return;

      const state = useGameStore.getState();
      if (state.controlMode !== 'PC') return;
      const key = e.key.toLowerCase();

      if (key === 'tab') {
        e.preventDefault();
        state.setScoreboardOpen(true);
        return;
      }
      if (key === 'escape') {
        if (state.pendingSkillSlot || state.attackMoveActive) {
          engine.cancelAim();
          state.setAttackMoveActive(false);
          engine.showAttackRangeRing(false);
        } else {
          state.toggleSettings();
        }
        return;
      }
      if (key === 'p') {
        state.toggleShop();
        return;
      }
      if (key === 'y') {
        state.setCameraLocked(!state.cameraLocked);
        return;
      }
      if (key === ' ') {
        e.preventDefault();
        engine.setSpaceRecenter(true);
        return;
      }
      if (key === 's') {
        engine.issueStop();
        return;
      }
      if (key === 'b') {
        engine.startRecall();
        return;
      }
      if (key === 'a') {
        engine.cancelAim();
        state.setAttackMoveActive(true);
        engine.showAttackRangeRing(true);
        return;
      }
      if (key === 'd') {
        engine.castSummoner(0);
        return;
      }
      if (key === 'f') {
        engine.castSummoner(1);
        return;
      }
      if (key === '4') {
        engine.placeWard();
        return;
      }
      const itemKeyMap: Record<string, number> = { '1': 0, '2': 1, '3': 2, '5': 3, '6': 4, '7': 5 };
      if (key in itemKeyMap) {
        engine.useItem(itemKeyMap[key]);
        return;
      }
      if (key === 'q' || key === 'w' || key === 'e' || key === 'r') {
        const slot = key.toUpperCase() as 'Q' | 'W' | 'E' | 'R';
        state.setAttackMoveActive(false);
        if (state.castMode === 'QUICK') {
          engine.castSkill(slot);
        } else {
          engine.beginSkillAim(slot);
        }
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const state = useGameStore.getState();
      if (e.key.toLowerCase() === 'tab') state.setScoreboardOpen(false);
      if (e.key === ' ') engine.setSpaceRecenter(false);
    };

    const onMouseMove = (e: MouseEvent) => {
      const state = useGameStore.getState();
      if (state.controlMode !== 'PC') return;
      engine.updateAimFromScreen(e.clientX, e.clientY);

      if (!state.cameraLocked && !state.settingsOpen && !state.shopOpen) {
        const margin = 28;
        let vx = 0;
        let vz = 0;
        if (e.clientX < margin) vx = -1;
        else if (e.clientX > window.innerWidth - margin) vx = 1;
        if (e.clientY < margin) vz = -1;
        else if (e.clientY > window.innerHeight - margin) vz = 1;
        engine.setEdgePan(vx, vz);
      } else {
        engine.setEdgePan(0, 0);
      }
    };

    const onMouseLeave = () => engine.setEdgePan(0, 0);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseleave', onMouseLeave);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseleave', onMouseLeave);
      engine.dispose();
      engineRef.current = null;
    };
  }, [matchJoin?.matchRoomId]);

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const engine = engineRef.current;
    const state = useGameStore.getState();
    if (!engine || state.controlMode !== 'PC') return;

    if (e.button === 2) {
      if (state.pendingSkillSlot || state.attackMoveActive) {
        engine.cancelAim();
        state.setAttackMoveActive(false);
        engine.showAttackRangeRing(false);
      }
      engine.issueMoveOrAttack(e.clientX, e.clientY, false);
    } else if (e.button === 0) {
      if (state.pendingSkillSlot) {
        const world = engine.screenToWorld(e.clientX, e.clientY);
        engine.castSkill(state.pendingSkillSlot, world ?? undefined);
      } else if (state.attackMoveActive) {
        state.setAttackMoveActive(false);
        engine.showAttackRangeRing(false);
        engine.issueMoveOrAttack(e.clientX, e.clientY, true);
      }
    }
  };

  return (
    <div
      className="relative h-full w-full overflow-hidden bg-slate-950"
      onContextMenu={(e) => e.preventDefault()}
    >
      <div
        ref={containerRef}
        className="h-full w-full cursor-default"
        onMouseDown={handleCanvasMouseDown}
      />
      {controlMode === 'PC' ? <PcHud engineRef={engineRef} /> : <MobileHud engineRef={engineRef} />}
      <Overlays engineRef={engineRef} />
    </div>
  );
}

export function App() {
  const screen = useAppStore((s) => s.screen);
  if (screen === 'AUTH') return <AuthScreen />;
  if (screen === 'HUB' || screen === 'LOBBY') return <HubAndLobby />;
  return <InGameView />;
}
