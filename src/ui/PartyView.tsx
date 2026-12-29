import { useEffect, useState } from 'react';
import type { RoomClient } from '../client';
import { animalInfo } from '../lib/animals';
import { sfx } from '../lib/sfx';
import { BOARD, ITEMS, SQUARE_INFO, squarePos, type ItemId } from '../party/board';
import type { PartyAction, PartyState } from '../party/logic';
import type { RoomState } from '../types';
import { Avatar } from './Avatar';
import { nameOf, PlayerTag, RankingList } from './common';
import { useNow, useOnChange } from './hooks';
import { SessionView } from './SessionView';

export function PartyView({ client, state, party }: { client: RoomClient; state: RoomState; party: PartyState }) {
  const send = (a: PartyAction) => client.act({ k: 'party', a });
  const host = client.isHost;

  // コインの増減で効果音
  useOnChange(JSON.stringify(party.delta), (v, prev) => {
    if (prev !== undefined && v !== '{}') sfx.coin();
  });

  if ((party.phase === 'session' || party.phase === 'mg-result') && party.session) {
    const footer = (
      <>
        <AutoNext until={party.phaseUntil} client={client} />
        {host && (
          <button className="btn big primary" onClick={() => send({ k: 'next' })}>
            つぎへ
          </button>
        )}
      </>
    );
    return <SessionView key={party.session.id} client={client} state={state} session={party.session} resultFooter={footer} />;
  }

  if (party.phase === 'bonus') return <BonusView state={state} party={party} client={client} />;
  if (party.phase === 'final' && party.final) return <FinalView state={state} party={party} client={client} />;

  return (
    <div className="party">
      <Scoreboard state={state} party={party} me={client.me} />
      <Board state={state} party={party} client={client} />
      <ActionPanel state={state} party={party} client={client} send={send} />
    </div>
  );
}

function AutoNext({ until, client }: { until: number; client: RoomClient }) {
  const t = useNow(client.hostNow);
  const left = Math.max(0, Math.ceil((until - t) / 1000));
  return <p className="small center">{left} 秒後にすごろくへ戻ります</p>;
}

function Scoreboard({ state, party, me }: { state: RoomState; party: PartyState; me: string }) {
  const cur = party.order[party.cur];
  return (
    <div className="scoreboard">
      <div className="turn">
        ターン <b>{Math.min(party.turn, party.maxTurns)}</b>/{party.maxTurns}
        {party.turn === party.maxTurns && <span className="last">ラスト!</span>}
      </div>
      <div className="score-row">
        {party.order.map((id) => {
          const p = state.players.find((x) => x.id === id);
          const pp = party.players[id];
          const d = party.delta[id];
          if (!p) return null;
          return (
            <div key={id} className={`score-chip ${id === cur ? 'cur' : ''} ${id === me ? 'me' : ''} ${p.connected ? '' : 'offline'}`} style={{ borderColor: animalInfo(p.animal).color }}>
              <Avatar animal={p.animal} size={30} mood={d > 0 ? 'happy' : d < 0 ? 'sad' : 'normal'} />
              <div className="score-vals">
                <span className="nm">{p.name}</span>
                <span>👑{pp.crowns} 🪙{pp.coins}</span>
                {pp.items.length > 0 && <span className="items">{pp.items.map((i) => ITEMS[i].icon).join('')}</span>}
              </div>
              {d ? (
                <span key={`${d}-${party.phase}`} className={`delta ${d < 0 ? 'neg' : ''}`}>
                  {d > 0 ? `+${d}` : d}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Board({ state, party, client }: { state: RoomState; party: PartyState; client: RoomClient }) {
  const cur = party.order[party.cur];
  const curP = state.players.find((p) => p.id === cur);
  // 同じマスのコマをずらす
  const byPos = new Map<number, string[]>();
  for (const id of party.order) {
    const pos = party.players[id].pos;
    byPos.set(pos, [...(byPos.get(pos) ?? []), id]);
  }
  return (
    <div className="board">
      {BOARD.map((type, i) => {
        const { row, col } = squarePos(i);
        const crown = party.crownAt.includes(i);
        return (
          <div key={i} className={`sq sq-${type} ${crown ? 'crown' : ''}`} style={{ gridRow: row, gridColumn: col }}>
            <span className="sq-icon">{crown ? '👑' : i === 0 ? 'S' : SQUARE_INFO[type].icon}</span>
          </div>
        );
      })}
      {party.order.map((id) => {
        const p = state.players.find((x) => x.id === id);
        if (!p) return null;
        const pos = party.players[id].pos;
        const { row, col } = squarePos(pos);
        const stack = byPos.get(pos)!;
        const k = stack.indexOf(id);
        const off = stack.length > 1 ? (k - (stack.length - 1) / 2) * 7 : 0;
        return (
          <div
            key={id}
            className={`piece ${id === cur ? 'cur' : ''}`}
            style={{ left: `calc(${((col - 1) / 7) * 100}% + ${off}px)`, top: `calc(${((row - 1) / 7) * 100}% - ${id === cur ? 10 : 4}px)`, zIndex: id === cur ? 5 : 2 + k }}
          >
            <Avatar animal={p.animal} size={30} />
          </div>
        );
      })}
      <div className="board-center">
        {curP && party.phase !== 'order' && <PlayerTag p={curP} size={40} you={cur === client.me} />}
        <Dice party={party} />
        <p className="board-msg">{party.msg}</p>
      </div>
    </div>
  );
}

function Dice({ party }: { party: PartyState }) {
  const [spin, setSpin] = useState(0);
  const rolling = party.phase === 'dice';
  useEffect(() => {
    if (!rolling) return;
    let n = 0;
    const iv = setInterval(() => {
      setSpin(1 + Math.floor(Math.random() * 6));
      sfx.dice();
      if (++n > 8) clearInterval(iv);
    }, 80);
    return () => clearInterval(iv);
  }, [rolling, party.dice?.join(',')]);
  if (!party.dice) return null;
  const settled = !rolling || spin === 0;
  return (
    <div className="dice-row">
      {party.dice.map((d, i) => (
        <span key={i} className={`dice ${rolling ? 'rolling' : ''}`}>
          {rolling && !settled ? spin : d}
        </span>
      ))}
      {party.phase === 'moving' && <span className="remain">のこり {party.remaining}</span>}
    </div>
  );
}

function ActionPanel({ state, party, client, send }: { state: RoomState; party: PartyState; client: RoomClient; send: (a: PartyAction) => void }) {
  const me = client.me;
  const cur = party.order[party.cur];
  const mine = cur === me;
  const pl = party.players[me];
  const [mode, setMode] = useState<null | 'choose' | 'thief'>(null);
  const others = party.order.filter((id) => id !== me);

  useEffect(() => setMode(null), [party.phase, party.cur]);

  if (!mine || !pl) {
    return (
      <div className="action-panel">
        <p>{party.phase === 'order' ? 'まもなくスタート!' : `${nameOf(state.players, cur)} の番です`}</p>
        {client.isHost && (party.phase === 'land' || party.phase === 'order') && (
          <button className="link-btn" onClick={() => send({ k: 'next' })}>
            すすめる ▶
          </button>
        )}
      </div>
    );
  }

  if (party.phase === 'preroll') {
    if (mode === 'choose') {
      return (
        <div className="action-panel">
          <p>出したい目を選んでね</p>
          <div className="btn-row">
            {[1, 2, 3, 4, 5, 6].map((v) => (
              <button key={v} className="dice-btn" onClick={() => send({ k: 'use', item: 'choose', value: v })}>
                {v}
              </button>
            ))}
          </div>
          <button className="link-btn" onClick={() => setMode(null)}>
            やめる
          </button>
        </div>
      );
    }
    if (mode === 'thief') {
      return (
        <div className="action-panel">
          <p>だれからコインをもらう?</p>
          <div className="btn-row wrap">
            {others.map((id) => (
              <button
                key={id}
                className="btn"
                onClick={() => {
                  send({ k: 'use', item: 'thief', target: id });
                  setMode(null);
                }}
              >
                {nameOf(state.players, id)} 🪙{party.players[id].coins}
              </button>
            ))}
          </div>
          <button className="link-btn" onClick={() => setMode(null)}>
            やめる
          </button>
        </div>
      );
    }
    return (
      <div className="action-panel">
        <button
          className="btn big primary roll-btn"
          onClick={() => {
            sfx.tap();
            send({ k: 'roll' });
          }}
        >
          🎲 サイコロをふる{pl.doubleNext && '(2個)'}
        </button>
        {pl.items.length > 0 && (
          <div className="btn-row wrap">
            {pl.items.map((it, i) => (
              <button key={i} className="btn item-btn" onClick={() => (it === 'choose' || it === 'thief' ? setMode(it) : send({ k: 'use', item: it }))}>
                {ITEMS[it].icon} {ITEMS[it].name}を使う
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (party.phase === 'crown') {
    return (
      <div className="action-panel">
        <p>
          👑 コイン{party.crownPrice}枚で王冠と交換する?(いま 🪙{pl.coins})
        </p>
        <div className="btn-row">
          <button className="btn primary" onClick={() => send({ k: 'crown', buy: true })}>
            交換する!
          </button>
          <button className="btn" onClick={() => send({ k: 'crown', buy: false })}>
            やめておく
          </button>
        </div>
      </div>
    );
  }

  if (party.phase === 'shop') {
    return (
      <div className="action-panel">
        <p>🛒 ショップ(いま 🪙{pl.coins}・持てるのは2個まで)</p>
        <div className="shop-list">
          {(Object.keys(ITEMS) as ItemId[]).map((id) => (
            <button key={id} className="shop-item" disabled={pl.coins < ITEMS[id].price} onClick={() => send({ k: 'buy', item: id })}>
              <span className="emoji">{ITEMS[id].icon}</span>
              <span>
                <b>{ITEMS[id].name}</b>
                <small>{ITEMS[id].desc}</small>
              </span>
              <span className="price">🪙{ITEMS[id].price}</span>
            </button>
          ))}
        </div>
        <button className="link-btn" onClick={() => send({ k: 'buy', item: null })}>
          何も買わない
        </button>
      </div>
    );
  }

  if (party.phase === 'duel-pick') {
    return (
      <div className="action-panel">
        <p>⚔️ だれと対決する?</p>
        <div className="btn-row wrap">
          {others.map((id) => (
            <button key={id} className="btn" onClick={() => send({ k: 'duel', target: id })}>
              {nameOf(state.players, id)} 🪙{party.players[id].coins}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="action-panel">
      <p>あなたの番です</p>
    </div>
  );
}

function BonusView({ state, party, client }: { state: RoomState; party: PartyState; client: RoomClient }) {
  useEffect(() => sfx.fanfare(), []);
  return (
    <div className="screen result">
      <h2>🎉 ボーナス発表!</h2>
      {party.bonuses.map((b) => (
        <div key={b.title} className="card bonus">
          <h3>👑 {b.title}</h3>
          <p className="small">{b.desc}</p>
          {b.winners.length ? (
            b.winners.map((id) => <PlayerTag key={id} p={state.players.find((p) => p.id === id)} mood="happy" size={44} you={id === client.me} />)
          ) : (
            <p>該当者なし</p>
          )}
          <p className="small">王冠 +1!</p>
        </div>
      ))}
      {client.isHost && (
        <button className="btn big primary" onClick={() => client.act({ k: 'party', a: { k: 'next' } })}>
          結果を見る
        </button>
      )}
    </div>
  );
}

function FinalView({ state, party, client }: { state: RoomState; party: PartyState; client: RoomClient }) {
  useEffect(() => sfx.fanfare(), []);
  const winner = party.final![0];
  const wp = state.players.find((p) => p.id === winner[0]);
  return (
    <div className="screen result final">
      <h2>🏆 優勝!</h2>
      {wp && <Avatar animal={wp.animal} size={120} mood="happy" className="bob" />}
      <h3>{winner.map((id) => nameOf(state.players, id)).join(' & ')}</h3>
      <div className="card">
        <RankingList
          ranking={party.final!}
          players={state.players}
          me={client.me}
          extra={(id) => (
            <span>
              👑{party.players[id].crowns} 🪙{party.players[id].coins}
            </span>
          )}
        />
      </div>
      {client.isHost ? (
        <button className="btn big primary" onClick={() => client.act({ k: 'lobby' })}>
          ロビーへもどる
        </button>
      ) : (
        <p className="center-msg">ホストの操作を待っています…</p>
      )}
    </div>
  );
}
