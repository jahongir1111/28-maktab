import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, CheckCircle2, CircleAlert, KeyRound, PlugZap, Save, Sparkles, XCircle } from 'lucide-react';
import { Async, Button, Field, PageHeader, Skeleton, errorText } from '../../components/ui';
import { api } from '../../lib/api';
import { fmtDateTime } from '../../lib/format';
import { useToast } from '../../lib/toast';

const CHANNEL = { web: 'sayt', mobile: 'ilova', bot: 'Telegram', check: 'tekshiruv', import: 'import' };
const fmtInt = (n) => (n ?? 0).toLocaleString('uz-UZ');

/**
 * «Ziyo» providers: which one answers first and which take over when it fails, models, the real
 * state of each (actual answers and connection checks), usage and recent errors. API keys are never
 * sent here — only whether one is set, masked ("sk-ant-…ab12").
 */
export default function AiSettings() {
  const q = useQuery({ queryKey: ['admin-ai'], queryFn: () => api.get('/api/admin/ai'), refetchInterval: 30_000 });
  return (
    <>
      <PageHeader eyebrow="Ma’muriyat" title="AI sozlamalari" subtitle="«Ziyo» javoblarini qaysi xizmat beradi: asosiy va zaxira tartibi, modellar, haqiqiy holat va sarf." />
      <Async
        q={q}
        skeleton={
          <div className="stack">
            <Skeleton h={220} />
            <Skeleton h={220} />
          </div>
        }
      >
        {(d) => <Settings data={d} />}
      </Async>
    </>
  );
}

function Settings({ data }) {
  const qc = useQueryClient();
  const toast = useToast();
  // Only the settings part of the server's answer: the 30-second refresh also brings new usage numbers
  // and statuses, which must not throw away what the administrator is editing.
  const serverForm = JSON.stringify(toForm(data.providers));
  const [list, setList] = useState(() => JSON.parse(serverForm));
  const [checks, setChecks] = useState({});
  // A save (here or by another administrator) brings the server's order back.
  useEffect(() => setList(JSON.parse(serverForm)), [serverForm]);
  const dirty = JSON.stringify(list) !== serverForm;

  const save = useMutation({
    mutationFn: () => api.put('/api/admin/ai/settings', { providers: list.map(({ name, enabled, model }) => ({ name, enabled, model: model.trim() || null })) }),
    onSuccess: (d) => {
      qc.setQueryData(['admin-ai'], d);
      toast('AI sozlamalari saqlandi');
    },
  });
  const check = useMutation({
    mutationFn: (provider) => api.post('/api/admin/ai/check', provider ? { provider } : {}),
    onSuccess: (d) => {
      setChecks((prev) => ({ ...prev, ...Object.fromEntries(d.results.map((r) => [r.provider, r])) }));
      void qc.invalidateQueries({ queryKey: ['admin-ai'] });
      const bad = d.results.filter((r) => !r.ok).length;
      toast(bad ? `${bad} ta xizmat ishlamadi — tafsilotlar kartada` : 'Tekshirildi: haqiqiy javob keldi');
    },
  });

  const move = (i, dir) =>
    setList((prev) => {
      const next = [...prev];
      const j = i + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  const patch = (i, values) => setList((prev) => prev.map((p, k) => (k === i ? { ...p, ...values } : p)));

  const byName = Object.fromEntries(data.providers.map((p) => [p.name, p]));
  const active = list.filter((p) => p.enabled && byName[p.name]?.configured);
  const anyKey = data.providers.some((p) => p.configured);

  return (
    <div className="stack-lg">
      {!data.enabled && (
        <div className="alert alert-gold" role="status">
          <CircleAlert size={20} aria-hidden /> AI serverda o‘chirib qo‘yilgan (<code>AI_ENABLED=off</code>).
        </div>
      )}
      {!anyKey && (
        <div className="alert alert-info" role="status">
          <KeyRound size={20} aria-hidden style={{ flexShrink: 0 }} />
          <div>
            Hali hech bir AI kaliti kiritilmagan. Kalitlar faqat serverda saqlanadi: <code>server/.env</code> (yoki loyiha ildizidagi <code>.env</code>) fayliga yozing va saytni qayta ishga tushiring:
            <pre className="tiny" style={{ margin: '8px 0 0' }}>
              ANTHROPIC_API_KEY=…{'\n'}OPENAI_API_KEY=…{'\n'}GEMINI_API_KEY=…
            </pre>
          </div>
        </div>
      )}

      {!data.canManage && (
        <div className="alert alert-info" role="status" data-testid="ai-shared">
          <CircleAlert size={20} aria-hidden /> AI xizmatlari butun platforma uchun umumiy: ularni platforma (28-Global maktab ma’muriyati) sozlaydi. Bu yerda holat va maktabingiz sarfi ko‘rinadi.
        </div>
      )}
      <fieldset className="card" disabled={!data.canManage} style={{ border: 0, margin: 0, minInlineSize: 0 }}>
        <div className="card-head">
          <h2>Tartib</h2>
          <span className="tiny muted">yuqoridagi — asosiy; ishlamasa keyingisi javob beradi</span>
        </div>
        <p className="small" style={{ marginTop: 0 }}>
          {active.length
            ? active.map((p, i) => `${i === 0 ? 'Asosiy' : `Zaxira ${i}`}: ${byName[p.name].label}`).join(' → ')
            : 'Hozir hech bir xizmat javob bermaydi: kalit kiritilgan xizmatni yoqing.'}
        </p>
        <div className="stack">
          {list.map((p, i) => (
            <ProviderCard
              key={p.name}
              item={p}
              info={byName[p.name]}
              index={i}
              total={list.length}
              rank={active.findIndex((a) => a.name === p.name)}
              check={checks[p.name]}
              checking={check.isPending && (check.variables === p.name || check.variables === undefined)}
              onMove={(dir) => move(i, dir)}
              onPatch={(values) => patch(i, values)}
              onCheck={() => check.mutate(p.name)}
            />
          ))}
        </div>
        {save.error && (
          <div className="alert alert-error" role="alert" style={{ marginTop: 12 }}>
            {errorText(save.error)}
          </div>
        )}
        {check.error && (
          <div className="alert alert-error" role="alert" style={{ marginTop: 12 }}>
            {errorText(check.error)}
          </div>
        )}
        <div className="row" style={{ marginTop: 16 }}>
          <Button variant="primary" icon={<Save size={16} aria-hidden />} loading={save.isPending} disabled={!dirty} onClick={() => save.mutate()}>
            Saqlash
          </Button>
          <Button icon={<PlugZap size={16} aria-hidden />} loading={check.isPending && check.variables === undefined} disabled={!anyKey || check.isPending} onClick={() => check.mutate(undefined)}>
            Hammasini tekshirish
          </Button>
          <span className="tiny muted">Tekshiruv har bir xizmatga bitta kichik savol yuboradi (bir necha token).</span>
        </div>
      </fieldset>

      <RecentErrors items={data.recentErrors} labels={Object.fromEntries(data.providers.map((p) => [p.name, p.label]))} />

      <p className="tiny muted">
        Sayt, mobil ilova va Telegram bot «Ziyo»si shu bitta sozlama orqali ishlaydi. Har bir foydalanuvchiga kuniga {data.dailyLimit} ta javob. Savol va javob matnlari jurnalga yozilmaydi — faqat
        xizmat, natija, tokenlar va vaqt.
      </p>
    </div>
  );
}

function toForm(providers) {
  return providers.map((p) => ({ name: p.name, enabled: p.enabled, model: p.modelOverridden ? p.model : '' }));
}

function ProviderCard({ item, info, index, total, rank, check, checking, onMove, onPatch, onCheck }) {
  const s = info.status;
  const role = !info.configured ? 'kalit yo‘q' : !item.enabled ? 'o‘chiq' : rank === 0 ? 'Asosiy' : rank > 0 ? `Zaxira ${rank}` : 'o‘chiq';
  const roleClass = rank === 0 ? 'badge-gold' : rank > 0 ? 'badge-blue' : '';
  const id = `ai-model-${info.name}`;
  return (
    <article className="card" style={{ padding: 16, boxShadow: 'none' }} aria-labelledby={`${id}-title`}>
      <div className="row-between">
        <div className="row" style={{ gap: 10 }}>
          <Sparkles size={18} aria-hidden />
          <h3 id={`${id}-title`} style={{ margin: 0, fontSize: '1.05rem' }}>
            {info.label}
          </h3>
          <span className={`badge ${roleClass}`}>{role}</span>
        </div>
        <div className="row" style={{ gap: 6 }}>
          <Button size="sm" variant="ghost" icon={<ArrowUp size={16} aria-hidden />} disabled={index === 0} onClick={() => onMove(-1)} aria-label={`${info.label} — yuqoriga`} />
          <Button size="sm" variant="ghost" icon={<ArrowDown size={16} aria-hidden />} disabled={index === total - 1} onClick={() => onMove(1)} aria-label={`${info.label} — pastga`} />
        </div>
      </div>

      <div className="grid-2" style={{ marginTop: 12 }}>
        <div className="stack" style={{ gap: 8 }}>
          <div className="small icon-text-wrap">
            <KeyRound size={14} aria-hidden />
            {info.configured ? (
              <span>
                Kalit: <code>{info.keyMasked}</code> <span className="muted">({info.keyVar}, serverda)</span>
              </span>
            ) : (
              <span>
                Kalit kiritilmagan — kompyuterda <code>./kalit.sh</code> bilan kiriting (yoki <code>server/.env</code> ga <code>{info.keyVar}=…</code> yozing).
                {info.keyPage && (
                  <>
                    {' '}
                    Kalit olish:{' '}
                    <a href={info.keyPage} target="_blank" rel="noreferrer noopener">
                      {info.keyPage.replace(/^https:\/\//, '').replace(/\/$/, '')}
                    </a>
                  </>
                )}
              </span>
            )}
          </div>
          {info.freeTier && <div className="small muted">{info.freeTier}</div>}
          {info.terms && (
            <p className="tiny muted" role="note" style={{ margin: 0 }}>
              {info.terms}
            </p>
          )}
          <label className="check">
            <input type="checkbox" checked={item.enabled} onChange={(e) => onPatch({ enabled: e.target.checked })} /> Ishlatilsin
          </label>
          <Field label="Model" htmlFor={id} hint={`Bo‘sh qolsa: ${info.defaultModel}`}>
            <input id={id} className="input" value={item.model} placeholder={info.defaultModel} maxLength={100} onChange={(e) => onPatch({ model: e.target.value })} spellCheck={false} />
          </Field>
        </div>
        <div className="stack" style={{ gap: 8 }}>
          <StatusLine check={check} s={s} />
          <div className="tiny muted">
            Bugun: {fmtInt(info.today.requests)} so‘rov · {fmtInt(info.today.errors)} xato · {fmtInt(info.today.inputTokens + info.today.outputTokens)} token
            <br />7 kun: {fmtInt(info.week.requests)} so‘rov · {fmtInt(info.week.errors)} xato · kiruvchi {fmtInt(info.week.inputTokens)} / chiquvchi {fmtInt(info.week.outputTokens)} token
            {info.week.fallbacks > 0 && <> · {fmtInt(info.week.fallbacks)} marta zaxira sifatida javob berdi</>}
          </div>
          <div>
            <Button size="sm" icon={<PlugZap size={16} aria-hidden />} loading={checking} disabled={!info.configured || checking} onClick={onCheck}>
              Ulanishni tekshirish
            </Button>
          </div>
        </div>
      </div>
    </article>
  );
}

/** The most recent fact about the provider: a check just made here, or what the server recorded. */
function StatusLine({ check, s }) {
  if (check) {
    return check.ok ? (
      <div className="alert alert-success" role="status">
        <CheckCircle2 size={18} aria-hidden style={{ flexShrink: 0 }} />
        <span>
          {check.message}
          {check.reply ? ` — «${check.reply}»` : ''}
        </span>
      </div>
    ) : (
      <div className="alert alert-error" role="alert">
        <XCircle size={18} aria-hidden style={{ flexShrink: 0 }} />
        <div>
          {check.message}
          {check.detail && <div className="tiny">{check.detail}</div>}
        </div>
      </div>
    );
  }
  if (!s) return <div className="small muted">Hali so‘rov ham, tekshiruv ham bo‘lmagan.</div>;
  const lastOk = s.lastOkAt ? new Date(s.lastOkAt).getTime() : 0;
  const lastErr = s.lastErrorAt ? new Date(s.lastErrorAt).getTime() : 0;
  return (
    <div className="stack" style={{ gap: 4 }}>
      {s.lastCheckAt && (
        <div className="small icon-text-wrap">
          {s.lastCheckOk ? <CheckCircle2 size={14} color="var(--success)" aria-hidden /> : <XCircle size={14} color="var(--danger)" aria-hidden />}
          <span>
            Oxirgi tekshiruv {fmtDateTime(s.lastCheckAt)}: {s.lastCheckOk ? `ishladi (${s.lastCheckLatencyMs} ms)` : 'ishlamadi'}
          </span>
        </div>
      )}
      {s.lastOkAt && <div className="small">Oxirgi muvaffaqiyatli javob: {fmtDateTime(s.lastOkAt)}</div>}
      {lastErr > lastOk && (
        <div className="small" style={{ color: 'var(--danger)' }}>
          Oxirgi xato {fmtDateTime(s.lastErrorAt)}: {s.lastErrorHint}
          {s.lastErrorDetail && <div className="tiny muted">{s.lastErrorDetail}</div>}
        </div>
      )}
    </div>
  );
}

function RecentErrors({ items, labels }) {
  if (!items.length) return null;
  return (
    <section className="card">
      <div className="card-head">
        <h2>So‘nggi xatolar</h2>
        <span className="tiny muted">oxirgi {items.length} ta</span>
      </div>
      <div className="table-wrap">
        <table className="table table-responsive">
          <thead>
            <tr>
              <th>Vaqt</th>
              <th>Xizmat</th>
              <th>Qayerdan</th>
              <th>Sabab</th>
            </tr>
          </thead>
          <tbody>
            {items.map((e, i) => (
              <tr key={`${e.at}-${i}`}>
                <td data-label="Vaqt">{fmtDateTime(e.at)}</td>
                <td data-label="Xizmat">
                  <div>
                    {labels[e.provider] ?? e.provider}
                    <div className="tiny muted">{e.model}</div>
                  </div>
                </td>
                <td data-label="Qayerdan">{CHANNEL[e.channel] ?? e.channel}</td>
                <td data-label="Sabab" className="cell-long">
                  <div>
                    {e.hint}
                    {e.detail && <div className="tiny muted">{e.detail}</div>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
