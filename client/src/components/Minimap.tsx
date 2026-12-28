import type React from 'react';
import { MAP_DATA, getChampionCircleIconUrl } from '@moba/shared';
import { useGameStore } from '../store/useGameStore.ts';
import type { MobaEngine } from '../game/MobaEngine.ts';

interface MinimapProps {
  engineRef: React.RefObject<MobaEngine | null>;
  sizePx?: number;
}

export function Minimap({ engineRef, sizePx = 176 }: MinimapProps) {
  const hud = useGameStore((s) => s.hud);
  const S = MAP_DATA.size;

  // Map world (x, z) where Blue is (0,0) bottom-left and Red is (150,150) top-right onto SVG
  const toSvgX = (x: number) => (x / S) * 100;
  const toSvgY = (z: number) => (1 - z / S) * 100;

  const toWorld = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x: nx * S, z: (1 - ny) * S };
  };

  return (
    <div
      style={{ width: sizePx, height: sizePx }}
      className="relative overflow-hidden rounded-lg border-2 border-amber-500/60 bg-slate-950/95 shadow-2xl select-none cursor-crosshair"
      onContextMenu={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        e.stopPropagation();
        const w = toWorld(e);
        if (e.button === 2) {
          engineRef.current?.issueMoveToWorld(w.x, w.z);
          return;
        }
        e.currentTarget.setPointerCapture(e.pointerId);
        engineRef.current?.panCameraToWorld(w.x, w.z);
      }}
      onPointerMove={(e) => {
        if ((e.buttons & 1) !== 0) {
          e.stopPropagation();
          const w = toWorld(e);
          engineRef.current?.panCameraToWorld(w.x, w.z);
        }
      }}
    >
      <svg viewBox="0 0 100 100" className="h-full w-full">
        {/* Jungle floor */}
        <rect x="0" y="0" width="100" height="100" fill="#132a20" />
        {/* River */}
        <line x1="12" y1="12" x2="88" y2="88" stroke="#0e7490" strokeWidth="7" strokeLinecap="round" opacity="0.7" />
        {/* 3 Lanes */}
        <polyline points="10,90 9,10 90,10" fill="none" stroke="#857b63" strokeWidth="5.5" strokeLinejoin="round" />
        <line x1="10" y1="90" x2="90" y2="10" stroke="#857b63" strokeWidth="5.5" />
        <polyline points="10,90 90,90 90,10" fill="none" stroke="#857b63" strokeWidth="5.5" strokeLinejoin="round" />
        {/* Bases */}
        <circle cx={toSvgX(14)} cy={toSvgY(14)} r="10" fill="#1d4ed8" opacity="0.35" />
        <circle cx={toSvgX(136)} cy={toSvgY(136)} r="10" fill="#be123c" opacity="0.35" />
        {/* Turrets */}
        {MAP_DATA.turrets.map((t) => (
          <circle
            key={t.id}
            cx={toSvgX(t.x)}
            cy={toSvgY(t.z)}
            r="1.7"
            fill={t.team === 'BLUE' ? '#38bdf8' : '#fb7185'}
          />
        ))}
        {/* Live Minions, Jungle Monsters, Wards & Visible Champions (Circular Portraits on Minimap!) */}
        {hud.minimapUnits.map((u) =>
          u.kind === 'CHAMP' && u.slug ? (
            <g key={u.id} transform={`translate(${toSvgX(u.x)}, ${toSvgY(u.z)})`}>
              <circle r="4.1" fill={u.team === 'BLUE' ? '#38bdf8' : '#f43f5e'} />
              <image
                href={getChampionCircleIconUrl(u.slug)}
                x="-3.4"
                y="-3.4"
                width="6.8"
                height="6.8"
              />
            </g>
          ) : (
            <circle
              key={u.id}
              cx={toSvgX(u.x)}
              cy={toSvgY(u.z)}
              r={u.kind === 'CHAMP' ? 2.8 : u.kind === 'MONSTER' ? 2.1 : u.kind === 'WARD' ? 1.8 : 1.15}
              fill={
                u.kind === 'WARD'
                  ? '#facc15'
                  : u.kind === 'MONSTER'
                    ? '#a855f7'
                    : u.team === 'BLUE'
                      ? '#38bdf8'
                      : '#f43f5e'
              }
            />
          ),
        )}
        {/* Practice enemies (offline mode) */}
        {hud.enemies.map(
          (en) =>
            en.hp > 0 && (
              <circle
                key={en.id}
                cx={toSvgX(en.x)}
                cy={toSvgY(en.z)}
                r={en.kind === 'CHAMPION' ? 2.6 : 1.5}
                fill="#ef4444"
                stroke="#fff"
                strokeWidth="0.6"
              />
            ),
        )}
        {/* Player champion circular portrait */}
        <g transform={`translate(${toSvgX(hud.playerX)}, ${toSvgY(hud.playerZ)})`}>
          <circle r="4.9" fill="#fef08a" stroke="#010a13" strokeWidth="0.6" />
          <image
            href={getChampionCircleIconUrl(hud.championSlug)}
            x="-4.1"
            y="-4.1"
            width="8.2"
            height="8.2"
          />
        </g>
        {/* Camera viewport box */}
        <rect
          x={toSvgX(hud.cameraX) - 11}
          y={toSvgY(hud.cameraZ) - 7.5}
          width="22"
          height="15"
          fill="none"
          stroke="#f8fafc"
          strokeWidth="1"
          opacity="0.85"
        />
      </svg>
    </div>
  );
}
