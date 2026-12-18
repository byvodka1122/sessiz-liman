export type MaterialKind = 'wood' | 'metal' | 'concrete' | 'plastic' | 'glass' | 'flesh';

export interface MaterialProps {
  /** kg/m³ */
  density: number;
  friction: number;
  restitution: number;
  /** mermi bu malzemeyi delebilir mi */
  penetrable: boolean;
  /** delerken her cm kalınlıkta kaybedilen hız oranı (0–1) */
  speedLossPerCm: number;
  /** sığ açıda seker mi */
  ricochet: boolean;
}

export const MATERIALS: Record<MaterialKind, MaterialProps> = {
  wood: { density: 600, friction: 0.6, restitution: 0.15, penetrable: true, speedLossPerCm: 0.04, ricochet: false },
  metal: { density: 7850, friction: 0.45, restitution: 0.2, penetrable: true, speedLossPerCm: 0.6, ricochet: true },
  concrete: { density: 2400, friction: 0.8, restitution: 0.05, penetrable: false, speedLossPerCm: 1, ricochet: false },
  plastic: { density: 950, friction: 0.5, restitution: 0.25, penetrable: true, speedLossPerCm: 0.03, ricochet: false },
  glass: { density: 2500, friction: 0.4, restitution: 0.1, penetrable: true, speedLossPerCm: 0.1, ricochet: false },
  flesh: { density: 1000, friction: 0.7, restitution: 0.0, penetrable: true, speedLossPerCm: 0.035, ricochet: false },
};
