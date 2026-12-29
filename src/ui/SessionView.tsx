import { useCallback, useEffect, useState } from 'react';
import type { RoomClient } from '../client';
import { gameById } from '../games/registry';
import { sfx } from '../lib/sfx';
import type { RoomState, Session } from '../types';
import { nameOf, PlayerTag, RankingList } from './common';
import { useNow } from './hooks';

/** ミニゲーム1回分(説明 → プレイ → 結果)。フリープレイとパーティー共通 */
export function SessionView({ client, state, session, resultFooter }: { client: RoomClient; state: RoomState; session: Session; resultFooter?: React.ReactNode }) {
  const me = client.me;
  const myMatch = session.matches.find((m) => m.players.includes(me));
  const spectator = !myMatch;
  const players = state.players;

  if (session.phase === 'intro') return <Intro client={client} state={state} session={session} />;

  if (session.phase === 'result') return <Result client={client} state={state} session={session} footer={resultFooter} />;

  // プレイ中
  const match = myMatch ?? session.matches[0];
  const matchPlayers = match.players.map((id) => players.find((p) => p.id === id)!).filter(Boolean);
  return (
    <div className="session-play">
      {spectator && <SpectatorBar client={client} state={state} session={session} />}
      <GameHost key={match.id} client={client} matchId={match.id} gameId={session.gameId} state={match.state} players={matchPlayers} teams={match.teams} spectator={spectator} done={!!match.ranking} />
    </div>
  );
}


function Result({ client, state, session, footer }: { client: RoomClient; state: RoomState; session: Session; footer?: React.ReactNode }) {
  const def = gameById(session.gameId)!;
  const me = client.me;
  const players = state.players;
  useEffect(() => sfx.fanfare(), []);
    return (
      <div className="screen result">
        <h2>
          {def.emoji} {session.title} の結果
        </h2>
        {session.matches.map((m) => (
          <div key={m.id} className="card">
            {session.matches.length > 1 && <h4>{m.players.map((id) => nameOf(players, id)).join(' vs ')}</h4>}
            <RankingList ranking={m.ranking ?? []} players={players} me={me} extra={session.rewards ? (id) => reward(session.rewards![id]) : undefined} />
          </div>
        ))}
        {session.spectators.length > 0 && session.rewards && (
          <div className="card">
            <h4>観戦・予想</h4>
            {session.spectators.map((id) => (
              <div key={id} className="row">
                <PlayerTag p={players.find((p) => p.id === id)} you={id === me} />
                <span>{session.predictions[id] ? `予想: ${nameOf(players, session.predictions[id])}` : '予想なし'}</span>
                {reward(session.rewards![id] ?? 0)}
              </div>
            ))}
          </div>
        )}
        {footer}
      </div>
    );
}

function reward(n: number | undefined) {
  if (n === undefined) return null;
  return <b className={`coin-delta ${n < 0 ? 'neg' : ''}`}>{n >= 0 ? `+${n}` : n} 🪙</b>;
}

function GameHost({ client, matchId, gameId, state, players, teams, spectator, done }: { client: RoomClient; matchId: string; gameId: string; state: any; players: any[]; teams?: string[][]; spectator: boolean; done: boolean }) {
  const def = gameById(gameId)!;
  const send = useCallback((a: any) => client.act({ k: 'game', matchId, a }), [client, matchId]);
  if (!state) return null;
  const View = def.View;
  return (
    <>
      <View state={state} me={client.me} players={players} teams={teams} send={send} now={client.hostNow} spectator={spectator} />
      {done && <div className="waiting-overlay">ほかの試合を待っています…</div>}
    </>
  );
}

function Intro({ client, state, session }: { client: RoomClient; state: RoomState; session: Session }) {
  const def = gameById(session.gameId)!;
  const me = client.me;
  const t = useNow(client.hostNow);
  const [pressed, setPressed] = useState(false);
  const isPlayer = session.matches.some((m) => m.players.includes(me));
  const ready = session.ready.includes(me) || pressed;
  const left = Math.max(0, Math.ceil((session.introDeadline - t) / 1000));
  const allIds = session.matches.flatMap((m) => m.players);

  return (
    <div className="screen intro">
      <div className="intro-emoji">{def.emoji}</div>
      <h2>{session.title}</h2>
      <ol className="howto">
        {def.howTo.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ol>
      {(def.format !== 'ffa' || session.matches.length > 1 || session.spectators.length > 0) && (
        <div className="card matchups">
          {session.matches.map((m, gi) => (
            <div key={m.id} className="matchup">
              {def.format === 'ffa' && session.matches.length > 1 && <b className="group-label">{gi + 1}組</b>}
              {m.teams
                ? m.teams.map((team, i) => (
                    <span key={i} className="team">
                      {team.map((id) => (
                        <PlayerTag key={id} p={state.players.find((p) => p.id === id)} size={26} you={id === me} />
                      ))}
                    </span>
                  ))
                : m.players.map((id, i) => (
                    <span key={id}>
                      {i > 0 && <b className="vs">{def.format === 'ffa' ? '・' : 'VS'}</b>}
                      <PlayerTag p={state.players.find((p) => p.id === id)} size={30} you={id === me} />
                    </span>
                  ))}
            </div>
          ))}
          {session.spectators.length > 0 && <p className="small">観戦: {session.spectators.map((id) => nameOf(state.players, id)).join('、')}</p>}
        </div>
      )}
      {isPlayer ? (
        <button
          className="btn big primary"
          disabled={ready}
          onClick={() => {
            setPressed(true);
            client.act({ k: 'ready' });
          }}
        >
          {ready ? 'みんなを待っています…' : 'OK!'}
        </button>
      ) : (
        <SpectatorBar client={client} state={state} session={session} />
      )}
      <p className="small">
        準備OK: {session.ready.filter((id) => allIds.includes(id)).length}/{allIds.length}(あと {left} 秒で自動スタート)
      </p>
    </div>
  );
}

/** 観戦者用: 勝つ人を予想する */
function SpectatorBar({ client, state, session }: { client: RoomClient; state: RoomState; session: Session }) {
  const mine = session.predictions[client.me];
  const ids = session.matches.flatMap((m) => m.players);
  return (
    <div className="card spectator">
      <b>観戦中! 勝つ人を予想しよう{session.rewards === undefined ? '' : ''}</b>
      <div className="predict">
        {ids.map((id) => (
          <button key={id} className={`chip ${mine === id ? 'on' : ''}`} onClick={() => client.act({ k: 'predict', target: id })}>
            {nameOf(state.players, id)}
          </button>
        ))}
      </div>
    </div>
  );
}
