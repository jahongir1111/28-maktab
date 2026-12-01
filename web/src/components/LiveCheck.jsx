import { useEffect, useRef, useState } from 'react';
import { CheckStatus, ConnectionCheck } from 'livekit-client';
import { Activity, AlertTriangle, CheckCircle2, Circle, Loader2, MinusCircle, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { mediaProblem } from '../lib/live-media';
import { Button, Modal, errorText } from './ui';

/**
 * «Ulanishni tekshirish» (docs/LIVE.md): LiveKit's own connection test, run from this browser against the
 * school's live server in a private room of this person (POST /api/live/check). Every line is what really
 * happened — signalling, WebRTC, the TURN relay, UDP vs TCP, reconnecting and, for those who speak, the
 * microphone and the camera — explained in plain words, with LiveKit's own messages under «Texnik tafsilotlar».
 */
const STEPS = [
  { id: 'ws', run: (c) => c.checkWebsocket(), name: 'Server bilan aloqa', what: 'Brauzer jonli efir serveriga (wss://) ulana oladimi', critical: true },
  { id: 'rtc', run: (c) => c.checkWebRTC(), name: 'Video-aloqa (WebRTC)', what: 'Video va ovoz uchun ulanish: UDP yoki TCP', critical: true },
  { id: 'turn', run: (c) => c.checkTURN(), name: 'Zaxira yo‘l (TURN)', what: 'Qattiq cheklangan tarmoqlarda server orqali ulanish' },
  { id: 'proto', run: (c) => c.checkConnectionProtocol(), name: 'UDP va TCP sifati', what: 'Qaysi yo‘l ravonroq: tezlik, kechikish, yo‘qolgan paketlar (≈ 25 soniya)' },
  { id: 'reconnect', run: (c) => c.checkReconnect(), name: 'Uzilgandan keyin tiklanish', what: 'Internet bir zum uzilsa, aloqa o‘zi tiklanadimi' },
  { id: 'mic', run: (c) => c.checkPublishAudio(), name: 'Mikrofon', what: 'Ovozingiz serverga yetib boradimi', media: true },
  { id: 'cam', run: (c) => c.checkPublishVideo(), name: 'Kamera', what: 'Kamera tasviri serverga yetib boradimi (qora ekran emasmi)', media: true },
];

/** LiveKit's English messages → plain Uzbek (the originals stay under «Texnik tafsilotlar»). */
const SAY = [
  [/ports need to be open/i, () => 'Serverda UDP 7882 va TCP 7881 portlari ochiq bo‘lishi kerak.'],
  [/not configured for ICE\/TCP/i, () => 'Server TCP orqali ulanishga sozlanmagan — UDP yopiq tarmoqlarda efir ishlamaydi.'],
  [/No public IPv4 UDP candidates/i, () => 'Server o‘zining ommaviy IP manzilini e’lon qilmadi (LiveKit: use_external_ip yoki node_ip).'],
  [/TURN\/TLS is unavailable/i, () => 'TURN faqat UDP orqali ishlaydi (TLS’siz): faqat 443-port ochiq tarmoqlarda ulanish bo‘lmasligi mumkin.'],
  [/No TURN servers configured/i, () => 'Serverda TURN sozlanmagan.'],
  [/No STUN servers configured/i, () => 'Server STUN/TURN manzilini bermadi.'],
  [/best connection quality via (udp|tcp)/i, (m) => `Eng ravon yo‘l: ${m[1].toUpperCase()}.`],
  [/upstream bitrate: ([\d.]+) mbps/i, (m) => `Yuborish tezligi: ${m[1]} Mbit/s.`],
  [/RTT: ([\d.]+) ms/i, (m) => `Kechikish (borib-kelish): ${Math.round(Number(m[1]))} ms.`],
  [/jitter: ([\d.]+) ms/i, (m) => `Notekislik (jitter): ${Math.round(Number(m[1]))} ms.`],
  [/packets lost: ([\d.]+)%/i, (m) => `Yo‘qolgan paketlar: ${m[1]} %.`],
  [/bandwidth limited ([\d.]+)%/i, (m) => `Internet tezligi yetmagan vaqt: ${m[1]} %.`],
  [/cpu limited ([\d.]+)%/i, (m) => `Qurilma quvvati yetmagan vaqt: ${m[1]} %.`],
  [/only possible in Redis/i, () => 'Bitta serverli o‘rnatishda seans davom ettirilmaydi — sahifa o‘zi qaytadan ulanadi.'],
  [/Not able to reconnect|Did not attempt to reconnect/i, () => 'Seansni davom ettirib bo‘lmadi.'],
  [/Could not reconnect using (udp|tcp)/i, (m) => `${m[1].toUpperCase()} orqali qayta ulanib bo‘lmadi.`],
  [/black frames/i, () => 'Kamera faqat qora tasvir beryapti: qopqog‘i yopiq yoki boshqa dastur band qilgan.'],
  [/Websocket connection could not be established/i, () => 'WebSocket ulanishi o‘rnatilmadi.'],
  [/Server is insecure/i, () => 'Server manzili himoyalanmagan (ws://, wss:// emas) — brauzerlar to‘sishi mumkin.'],
  [/could not establish pc connection|connection timeout|timed out|timeout/i, () => 'Ulanish vaqti tugadi — javob kelmadi.'],
];
const say = (msg) => {
  for (const [re, fn] of SAY) {
    const m = re.exec(msg);
    if (m) return fn(m);
  }
  return null;
};

/** One line's state from LiveKit's result: critical checks fail; the others only warn. */
function stateOf(step, info) {
  if (info.status === CheckStatus.SKIPPED) return 'skip';
  if (info.status === CheckStatus.RUNNING || info.status === CheckStatus.IDLE) return 'run';
  if (info.status === CheckStatus.FAILED) return step.critical || step.media ? 'fail' : 'warn';
  return info.logs.some((l) => l.level === 'warning') ? 'warn' : 'ok';
}

const ICON = {
  wait: <Circle size={18} aria-hidden className="muted" />,
  run: <Loader2 size={18} aria-hidden className="spin" />,
  ok: <CheckCircle2 size={18} aria-hidden className="tone-ok" />,
  warn: <AlertTriangle size={18} aria-hidden className="tone-warn" />,
  fail: <XCircle size={18} aria-hidden className="tone-bad" />,
  skip: <MinusCircle size={18} aria-hidden className="muted" />,
};
const STATE_WORD = { wait: 'kutilmoqda', run: 'tekshirilmoqda', ok: 'o‘tdi', warn: 'ogohlantirish', fail: 'o‘tmadi', skip: 'o‘tkazildi' };

function verdict(rows, publishMedia) {
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  if (by.ws.state === 'fail')
    return {
      tone: 'bad',
      title: 'Jonli efir serveriga ulanib bo‘lmadi',
      text: 'Server ishlamayapti yoki bu tarmoq uning manzilini to‘syapti. Boshqa internet (masalan, mobil internet) bilan sinab ko‘ring va maktab administratoriga ayting.',
      admin: 'LiveKit ishlayaptimi (docker compose --profile live ps), live.<domen> DNS A yozuvi va sertifikati borligini tekshiring — docs/LIVE.md «Muammolar».',
    };
  if (by.rtc.state === 'fail')
    return {
      tone: 'bad',
      title: 'Server javob beryapti, lekin video yo‘li yopiq',
      text: 'Tarmoq yoki server firewall’i video va ovoz portlarini to‘syapti. Boshqa internet bilan sinab ko‘ring va maktab administratoriga ayting.',
      admin: 'Serverda UDP 7882, TCP 7881 va UDP 3478 ochiq bo‘lsin (ufw/iptables va Oracle’da Security List ham) — docs/LIVE.md.',
    };
  if (publishMedia && (by.mic.state === 'fail' || by.cam.state === 'fail'))
    return { tone: 'warn', title: 'Aloqa bor, lekin kamera yoki mikrofon ishlamadi', text: 'Sababi pastda yozilgan. Ruxsat bering yoki boshqa qurilmani tanlang, keyin qayta tekshiring.' };
  if (rows.some((r) => r.state === 'warn'))
    return { tone: 'warn', title: 'Efir ishlaydi — kichik ogohlantirishlar bor', text: 'Ular ba’zi tarmoqlarda (masalan, qattiq cheklangan Wi-Fi’da) sifat yoki ulanishga ta’sir qilishi mumkin.' };
  return { tone: 'ok', title: 'Hammasi joyida: efir shu qurilma va internetda ishlaydi', text: 'Ustozning kamerasi va ovozi shu yo‘l bilan keladi.' };
}

/** What the protocol test measured, from its numbers (not its labels). */
function protoSummary(data) {
  if (!data?.count) return null;
  const rtt = Math.round((data.rttTotal / data.count) * 1000);
  const mbps = (data.bitrateTotal / data.count / 1e6).toFixed(1);
  const lost = data.packetsSent ? ((data.packetsLost / data.packetsSent) * 100).toFixed(1) : '0.0';
  return `${String(data.protocol).toUpperCase()}: kechikish ${rtt} ms · yuborish ${mbps} Mbit/s · yo‘qolgan ${lost} %`;
}

export default function LiveCheck({ onClose }) {
  const fresh = () => STEPS.map((s) => ({ id: s.id, state: 'wait', logs: [], data: null, note: null }));
  const [rows, setRows] = useState(fresh);
  const [phase, setPhase] = useState('idle');
  const [error, setError] = useState(null);
  const [publishMedia, setPublishMedia] = useState(null);
  const [devices, setDevices] = useState(null);
  const ticket = useRef(null);
  const alive = useRef(true);
  const webrtc = typeof RTCPeerConnection === 'function';
  const secure = typeof window === 'undefined' || window.isSecureContext !== false;

  useEffect(() => {
    alive.current = true;
    navigator.mediaDevices
      ?.enumerateDevices?.()
      .then((list) => alive.current && setDevices({ cams: list.filter((d) => d.kind === 'videoinput').length, mics: list.filter((d) => d.kind === 'audioinput').length }))
      .catch(() => undefined);
    return () => {
      alive.current = false;
    };
  }, []);

  const set = (id, patch) => alive.current && setRows((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const run = async () => {
    setError(null);
    setRows(fresh());
    setPhase('running');
    try {
      // One ticket for ten minutes: «Qayta tekshirish» within that time uses it again.
      if (!ticket.current || ticket.current.until < Date.now()) {
        const t = await api.post('/api/live/check');
        ticket.current = { ...t, until: Date.now() + (t.expiresInSeconds - 90) * 1000 };
      }
    } catch (e) {
      if (!alive.current) return;
      setError(errorText(e));
      setPhase('error');
      return;
    }
    const { url, token, publishMedia: media } = ticket.current;
    setPublishMedia(media);
    const check = new ConnectionCheck(url, token);
    for (const step of STEPS) {
      if (!alive.current) return;
      if (step.media && (!media || !secure)) {
        const note = !media ? 'O‘quvchilar efirda ko‘radi va eshitadi — kamera va mikrofon kerak emas.' : 'Bu manzil https emas: brauzer kamera va mikrofonni bermaydi.';
        set(step.id, { state: 'skip', note });
        continue;
      }
      set(step.id, { state: 'run' });
      let info;
      try {
        info = await step.run(check);
      } catch (e) {
        info = { status: CheckStatus.FAILED, logs: [{ level: 'error', message: e?.message ?? String(e) }] };
      }
      const state = stateOf(step, info);
      let note = null;
      if (step.media && state === 'fail') {
        const err = info.logs.find((l) => l.level === 'error')?.message ?? '';
        note = say(err) ?? mediaProblem({ message: err, name: /permission|denied/i.test(err) ? 'NotAllowedError' : '' }, step.id === 'cam' ? 'Kamera' : 'Mikrofon').text;
      }
      if (step.id === 'turn' && state === 'skip') note = 'Serverda TURN sozlanmagan: odatiy internetda efir baribir ishlaydi.';
      set(step.id, { state, logs: info.logs ?? [], data: info.data ?? null, note });
    }
    if (alive.current) setPhase('done');
  };

  const v = phase === 'done' ? verdict(rows, publishMedia) : null;
  return (
    <Modal
      title="Jonli efir ulanishini tekshirish"
      onClose={onClose}
      wide
      footer={
        <>
          <Button onClick={onClose}>Yopish</Button>
          <Button variant="primary" icon={<Activity size={16} />} loading={phase === 'running'} disabled={!webrtc} onClick={() => void run()}>
            {phase === 'idle' ? 'Tekshirishni boshlash' : 'Qayta tekshirish'}
          </Button>
        </>
      }
    >
      <p className="small muted" style={{ margin: 0 }}>
        Shu qurilma va internet bilan maktabning jonli efir serveriga haqiqiy ulanish sinab ko‘riladi (≈ 1 daqiqa). Hech kim sizni ko‘rmaydi va eshitmaydi; hech narsa yozib olinmaydi.
        {publishMedia !== false && ' Kamera va mikrofon sinovida brauzer ruxsat so‘raydi.'}
      </p>
      <ul className="live-check-facts small" aria-label="Qurilma">
        <li data-tone={webrtc ? 'ok' : 'bad'}>{webrtc ? 'Brauzer WebRTC’ni qo‘llaydi' : 'Bu brauzer WebRTC’ni qo‘llamaydi — Chrome, Edge, Firefox yoki Safari’ning yangi versiyasini oching'}</li>
        <li data-tone={secure ? 'ok' : 'warn'}>{secure ? 'Manzil xavfsiz (https)' : 'Manzil https emas — bu yerda faqat ko‘rish va eshitish mumkin'}</li>
        {devices && (
          <li data-tone={devices.cams || devices.mics ? 'ok' : 'warn'}>
            Topilgan qurilmalar: {devices.cams} ta kamera, {devices.mics} ta mikrofon
          </li>
        )}
      </ul>

      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}

      <ol className="live-check-list" aria-live="polite">
        {STEPS.map((step) => {
          const r = rows.find((x) => x.id === step.id);
          // Warnings and errors in plain words; of the information lines only which way was the better one
          // (the protocol's numbers are in its summary line). A line the note already says is not repeated.
          const said = [
            ...new Set(
              r.logs
                .filter((l) => l.level !== 'info' || /best connection quality/i.test(l.message))
                .map((l) => say(l.message))
                .filter((t) => t && !(r.note ?? '').startsWith(t.replace(/\.$/, ''))),
            ),
          ];
          const proto = step.id === 'proto' ? protoSummary(r.data) : null;
          return (
            <li key={step.id} data-state={r.state}>
              <span className="live-check-icon">{ICON[r.state]}</span>
              <div className="live-check-body">
                <span>
                  <strong>{step.name}</strong> <span className="tiny muted">— {STATE_WORD[r.state]}</span>
                </span>
                <span className="tiny muted live-check-what">{step.what}</span>
                {r.note && <span className="small">{r.note}</span>}
                {proto && <span className="small">{proto}</span>}
                {said.length > 0 && (
                  <ul className="plain-list small">
                    {said.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                )}
                {r.logs.length > 0 && (
                  <details className="tiny muted">
                    <summary>Texnik tafsilotlar</summary>
                    <ul className="plain-list" translate="no">
                      {r.logs.map((l, i) => (
                        <li key={`${i}-${l.message}`}>
                          [{l.level}] {l.message}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </div>
            </li>
          );
        })}
      </ol>

      {v && (
        <div className="live-check-verdict" data-tone={v.tone} role="status">
          <strong>{v.title}</strong>
          <span className="small">{v.text}</span>
          {v.admin && <span className="tiny muted">Administrator uchun: {v.admin}</span>}
        </div>
      )}
    </Modal>
  );
}
