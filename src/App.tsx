import { useEffect, useState, useSyncExternalStore } from 'react';
import { RoomClient } from './client';
import { ANIMALS, type AnimalId } from './lib/animals';
import { loadProfile, myPlayerId, saveProfile, type Profile } from './lib/profile';
import { unlockAudio } from './lib/sfx';
import { keepScreenOn } from './lib/wakelock';
import { isLocalNet } from './net';
import { NetError } from './net/transport';
import { Avatar } from './ui/Avatar';
import { Room } from './ui/Room';

function codeFromHash(): string {
  const m = location.hash.match(/#\/join\/(\d{4})/);
  return m ? m[1] : '';
}

export function App() {
  const [profile, setProfile] = useState<Profile | null>(loadProfile);
  const [editing, setEditing] = useState(!profile);
  const [client, setClient] = useState<RoomClient | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState(codeFromHash);

  useEffect(() => {
    const onHash = () => setCode(codeFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // ホストはページを閉じる前に確認
  useEffect(() => {
    if (!client?.isHost) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [client]);

  const enter = async (fn: () => Promise<RoomClient>, label: string) => {
    unlockAudio();
    setBusy(label);
    setError(null);
    try {
      const c = await fn();
      setClient(c);
      keepScreenOn(true);
      history.replaceState(null, '', `${location.pathname}${location.search}#/join/${c.code}`);
    } catch (e) {
      setError(e instanceof NetError ? e.message : 'つながりませんでした。Wi-Fi を確認してください');
    } finally {
      setBusy(null);
    }
  };

  const leave = () => {
    client?.stop();
    setClient(null);
    keepScreenOn(false);
    history.replaceState(null, '', `${location.pathname}${location.search}#/`);
    setCode('');
  };

  if (client) return <ClientView client={client} onLeave={leave} />;

  if (!profile || editing) {
    return (
      <ProfileEditor
        initial={profile}
        onSave={(p) => {
          saveProfile(p);
          setProfile(p);
          setEditing(false);
        }}
      />
    );
  }

  return (
    <div className="screen home">
      <h1 className="logo">
        <span>スマホで</span>
        <span className="logo-big">パーティー</span>
      </h1>
      <div className="home-chars">
        {ANIMALS.map((a, i) => (
          <Avatar key={a.id} animal={a.id} size={44} mood={i % 3 === 0 ? 'happy' : 'normal'} className="bob" />
        ))}
      </div>
      <button className="me-card" onClick={() => setEditing(true)}>
        <Avatar animal={profile.animal} size={56} mood="happy" />
        <span>
          <b>{profile.name}</b>
          <small>タップで変更</small>
        </span>
      </button>

      {busy ? (
        <p className="center-msg">{busy}</p>
      ) : (
        <>
          <div className="card">
            <h2>部屋に入る</h2>
            <div className="join-row">
              <input inputMode="numeric" pattern="[0-9]*" maxLength={4} placeholder="部屋番号 4けた" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))} />
              <button className="btn primary" disabled={code.length !== 4} onClick={() => enter(() => RoomClient.join(code, myPlayerId(), profile), `部屋 ${code} に接続中…`)}>
                入る
              </button>
            </div>
          </div>
          <button className="btn big secondary" onClick={() => enter(() => RoomClient.create(myPlayerId(), profile), '部屋を作っています…')}>
            部屋を作る
          </button>
        </>
      )}
      {error && <p className="error">{error}</p>}
      <p className="note">みんな同じ Wi-Fi につないで遊んでね{isLocalNet && '(ローカルテストモード)'}</p>
    </div>
  );
}

function ClientView({ client, onLeave }: { client: RoomClient; onLeave: () => void }) {
  useSyncExternalStore(client.subscribe, client.getVersion);
  if (client.status === 'closed') {
    return (
      <div className="screen center">
        <p className="error">{client.error ?? '接続が切れました'}</p>
        <button className="btn primary" onClick={onLeave}>
          トップへ戻る
        </button>
      </div>
    );
  }
  if (!client.state) return <div className="screen center"><p className="center-msg">接続中…</p></div>;
  return (
    <>
      {client.status === 'reconnecting' && <div className="banner">再接続中…</div>}
      <Room client={client} state={client.state} onLeave={onLeave} />
    </>
  );
}

function ProfileEditor({ initial, onSave }: { initial: Profile | null; onSave: (p: Profile) => void }) {
  const [name, setName] = useState(initial?.name ?? '');
  const [animal, setAnimal] = useState<AnimalId>(initial?.animal ?? 'bear');
  return (
    <div className="screen profile">
      <h2>あなたのキャラ</h2>
      <Avatar animal={animal} size={120} mood="happy" className="bob" />
      <div className="animal-grid">
        {ANIMALS.map((a) => (
          <button key={a.id} className={`animal-btn ${a.id === animal ? 'sel' : ''}`} style={{ borderColor: a.id === animal ? a.color : undefined }} onClick={() => setAnimal(a.id)}>
            <Avatar animal={a.id} size={48} />
            <small>{a.name}</small>
          </button>
        ))}
      </div>
      <input className="name-input" placeholder="ニックネーム" maxLength={10} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn big primary" disabled={!name.trim()} onClick={() => onSave({ name: name.trim(), animal })}>
        OK
      </button>
    </div>
  );
}
