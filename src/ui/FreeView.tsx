import type { RoomClient } from '../client';
import { gameById } from '../games/registry';
import type { FreeActivity, RoomState } from '../types';
import { RankingList } from './common';
import { SessionView } from './SessionView';

export function FreeView({ client, state, act }: { client: RoomClient; state: RoomState; act: FreeActivity }) {
  const def = gameById(act.gameId)!;
  const host = client.isHost;

  if (act.final) {
    return (
      <div className="screen result">
        <h2>🏆 {def.title} 最終結果</h2>
        <div className="card">
          <RankingList ranking={act.final} players={state.players} me={client.me} />
        </div>
        {host ? (
          <div className="btn-row">
            <button className="btn primary" onClick={() => client.act({ k: 'start' })}>
              もう一回
            </button>
            <button className="btn" onClick={() => client.act({ k: 'lobby' })}>
              ゲームをえらぶ
            </button>
          </div>
        ) : (
          <p className="center-msg">ホストの操作を待っています…</p>
        )}
      </div>
    );
  }

  if (!act.session) return null;
  const footer = host ? (
    <button className="btn big primary" onClick={() => client.act({ k: 'next' })}>
      つぎへ
    </button>
  ) : (
    <p className="center-msg">ホストの操作を待っています…</p>
  );
  return <SessionView key={act.session.id} client={client} state={state} session={act.session} resultFooter={footer} />;
}
