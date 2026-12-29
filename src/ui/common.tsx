import { useEffect, useRef } from 'react';
import { sfx } from '../lib/sfx';
import type { PlayerInfo } from '../types';
import { Avatar } from './Avatar';

export function nameOf(players: PlayerInfo[], id: string) {
  return players.find((p) => p.id === id)?.name ?? '???';
}

export function PlayerTag({ p, mood, size = 28, you }: { p: PlayerInfo | undefined; mood?: 'normal' | 'happy' | 'sad'; size?: number; you?: boolean }) {
  if (!p) return null;
  return (
    <span className="ptag">
      <Avatar animal={p.animal} size={size} mood={mood} />
      <span className="ptag-name">
        {p.name}
        {you && <small>(あなた)</small>}
      </span>
    </span>
  );
}

/** startAt までの 3,2,1 表示。開始後は null を返す */
export function Countdown({ startAt, now }: { startAt: number; now: number }) {
  const left = startAt - now;
  const n = Math.ceil(left / 1000);
  const last = useRef(0);
  useEffect(() => {
    if (left > 0 && n !== last.current) {
      last.current = n;
      sfx.count();
    }
    if (left <= 0 && last.current !== 0) {
      last.current = 0;
      sfx.go();
    }
  }, [n, left]);
  if (left <= 0) return null;
  return (
    <div className="countdown">
      <span key={n}>{n}</span>
    </div>
  );
}

/** 順位表示(同順位はまとめて表示) */
export function RankingList({ ranking, players, me, extra }: { ranking: string[][]; players: PlayerInfo[]; me: string; extra?: (id: string) => React.ReactNode }) {
  let place = 1;
  return (
    <ol className="ranking">
      {ranking.map((group) => {
        const pl = place;
        place += group.length;
        return group.map((id) => (
          <li key={id} className={`rank-${pl} ${id === me ? 'me' : ''}`}>
            <span className="place">{pl}位</span>
            <PlayerTag p={players.find((p) => p.id === id)} mood={pl === 1 ? 'happy' : 'normal'} you={id === me} />
            {extra && <span className="rank-extra">{extra(id)}</span>}
          </li>
        ));
      })}
    </ol>
  );
}
