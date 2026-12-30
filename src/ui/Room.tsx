import QRCode from "qrcode";
import { useEffect, useState } from "react";
import type { RoomClient } from "../client";
import { GAMES, gameById, playableWith } from "../games/registry";
import { CPU_LEVEL_NAME } from "../games/cpuUtil";
import { ANIMALS } from "../lib/animals";
import type { RoomState } from "../types";
import { Avatar } from "./Avatar";
import { FreeView } from "./FreeView";
import { PartyView } from "./PartyView";

export function Room({
  client,
  state,
  onLeave,
}: {
  client: RoomClient;
  state: RoomState;
  onLeave: () => void;
}) {
  const act = state.activity;
  return (
    <div className="room">
      <header className="room-head">
        <span className="room-code">部屋 {state.code}</span>
        <button
          className="link-btn"
          onClick={() => {
            if (
              confirm(
                client.isHost
                  ? "部屋を閉じますか?(全員の接続が切れます)"
                  : "部屋から出ますか?",
              )
            )
              onLeave();
          }}
        >
          {client.isHost ? "部屋を閉じる" : "退出"}
        </button>
      </header>
      {!act && <Lobby client={client} state={state} />}
      {act?.kind === "free" && (
        <FreeView client={client} state={state} act={act} />
      )}
      {act?.kind === "party" && (
        <PartyView client={client} state={state} party={act.party} />
      )}
      <Stamps client={client} state={state} />
    </div>
  );
}

function Lobby({ client, state }: { client: RoomClient; state: RoomState }) {
  const [qr, setQr] = useState("");
  const url = `${location.origin}${location.pathname}${location.search}#/join/${state.code}`;
  useEffect(() => {
    QRCode.toDataURL(url, { margin: 1, width: 220 }).then(setQr, () =>
      setQr(""),
    );
  }, [url]);
  const s = state.settings;
  const host = client.isHost;
  const online = state.players.filter((p) => p.connected);
  const me = state.players.find((p) => p.id === client.me);
  const g = gameById(s.gameId);
  const canStart =
    s.mode === "party"
      ? online.length >= 2
      : !!g && playableWith(g, online.length);
  const set = (x: Partial<RoomState["settings"]>) =>
    client.act({ k: "settings", s: x });

  return (
    <div className="screen lobby">
      <div className="card invite">
        <div>
          <div className="big-code">{state.code}</div>
          <small>この番号かQRコードで参加</small>
        </div>
        {qr && <img src={qr} alt="参加用QRコード" width={110} height={110} />}
      </div>

      <div className="card">
        <h3>参加者 {state.players.length}人</h3>
        <ul className="player-list">
          {state.players.map((p) => (
            <li key={p.id} className={p.connected ? "" : "offline"}>
              <Avatar animal={p.animal} size={40} />
              <div className="p-info">
                <span>
                  {p.name}
                  {p.cpu !== undefined && (
                    <small className="badge cpu">CPU</small>
                  )}
                  {p.id === state.hostId && (
                    <small className="badge">ホスト</small>
                  )}
                  {p.id === client.me && (
                    <small className="badge you">あなた</small>
                  )}
                  {!p.connected && <small className="badge off">切断</small>}
                </span>
                {p.cpu !== undefined && (
                  <div className="cpu-ctl">
                    {host ? (
                      <>
                        <button
                          className="chip"
                          onClick={() =>
                            client.act({
                              k: "cpuLevel",
                              id: p.id,
                              level: ((p.cpu! + 1) % 3) as 0 | 1 | 2,
                            })
                          }
                        >
                          {CPU_LEVEL_NAME[p.cpu]}
                        </button>
                        <button
                          className="chip del"
                          aria-label="CPUをはずす"
                          onClick={() => client.act({ k: "cpuDel", id: p.id })}
                        >
                          ×
                        </button>
                      </>
                    ) : (
                      <small>{CPU_LEVEL_NAME[p.cpu]}</small>
                    )}
                  </div>
                )}
              </div>
            </li>
          ))}
        </ul>
        {host && state.players.length < 8 && (
          <button
            className="btn cpu-add"
            onClick={() => client.act({ k: "cpuAdd" })}
          >
            🤖 CPUを追加
          </button>
        )}
        {me && (
          <details className="animal-change">
            <summary>キャラを変える</summary>
            <div className="animal-grid small">
              {ANIMALS.map((a) => {
                const taken = state.players.some(
                  (p) =>
                    p.animal === a.id && p.id !== me.id && p.cpu === undefined,
                );
                return (
                  <button
                    key={a.id}
                    disabled={taken}
                    className={`animal-btn ${me.animal === a.id ? "sel" : ""}`}
                    onClick={() => client.act({ k: "animal", animal: a.id })}
                  >
                    <Avatar animal={a.id} size={36} />
                  </button>
                );
              })}
            </div>
          </details>
        )}
      </div>

      <div className="card">
        <div className="tabs">
          <button
            className={s.mode === "party" ? "on" : ""}
            disabled={!host}
            onClick={() => set({ mode: "party" })}
          >
            🎲 パーティー
          </button>
          <button
            className={s.mode === "free" ? "on" : ""}
            disabled={!host}
            onClick={() => set({ mode: "free" })}
          >
            🎮 フリープレイ
          </button>
        </div>
        {s.mode === "party" ? (
          <div className="party-settings">
            <p>
              すごろくを進めながらミニゲームで勝負! 王冠を一番集めた人の勝ち。
            </p>
            <div className="row">
              <span>ターン数</span>
              {[5, 10, 15].map((t) => (
                <button
                  key={t}
                  className={`chip ${s.turns === t ? "on" : ""}`}
                  disabled={!host}
                  onClick={() => set({ turns: t })}
                >
                  {t}
                </button>
              ))}
              <small>(約{s.turns * 4}分)</small>
            </div>
            <label className="row">
              <input
                type="checkbox"
                checked={s.bonus}
                disabled={!host}
                onChange={(e) => set({ bonus: e.target.checked })}
              />
              最後にボーナス発表あり
            </label>
          </div>
        ) : (
          <ul className="game-list">
            {GAMES.map((game) => {
              const ok = playableWith(game, online.length);
              return (
                <li key={game.id}>
                  <button
                    className={`game-item ${s.gameId === game.id ? "on" : ""}`}
                    disabled={!host}
                    onClick={() => set({ gameId: game.id })}
                  >
                    <span className="emoji">{game.emoji}</span>
                    <span>
                      <b>{game.title}</b>
                      <small>
                        {game.format === "1v1"
                          ? "1対1" + (online.length > 2 ? "(トーナメント)" : "")
                          : game.format === "team"
                            ? "チーム戦"
                            : `${game.minPlayers}〜${game.maxPlayers}人` +
                              (online.length > game.maxPlayers
                                ? "(組分けして同時に)"
                                : "")}
                        {!ok && " ・ 人数が合いません"}
                      </small>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {host ? (
        <button
          className="btn big primary start-btn"
          disabled={!canStart}
          onClick={() => client.act({ k: "start" })}
        >
          {canStart ? "はじめる!" : "あと1人以上まってね"}
        </button>
      ) : (
        <p className="center-msg">ホストがはじめるのを待っています…</p>
      )}
    </div>
  );
}

const STAMPS = ["👏", "😂", "😱", "🔥", "ナイス!", "えー!"];

function Stamps({ client, state }: { client: RoomClient; state: RoomState }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="stamp-float">
        {client.stamps.map((s) => {
          const p = state.players.find((x) => x.id === s.from);
          return (
            <div key={s.id} className="stamp-pop">
              {p && <Avatar animal={p.animal} size={28} />}
              <span>{s.s}</span>
            </div>
          );
        })}
      </div>
      <div className={`stamp-bar ${open ? "open" : ""}`}>
        {open &&
          STAMPS.map((s) => (
            <button
              key={s}
              onClick={() => {
                client.act({ k: "stamp", s });
                setOpen(false);
              }}
            >
              {s}
            </button>
          ))}
        <button
          className="stamp-toggle"
          onClick={() => setOpen(!open)}
          aria-label="スタンプ"
        >
          {open ? "×" : "💬"}
        </button>
      </div>
    </>
  );
}
